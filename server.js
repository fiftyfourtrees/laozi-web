const express = require('express');
const cors = require('cors');
const multer = require('multer');
const AdmZip = require('adm-zip');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { performance } = require('perf_hooks');
require('dotenv').config();

function generateRequestId() {
  return Math.random().toString(36).slice(2, 8);
}

function formatDuration(ms) {
  if (ms < 1000) {
    return `${ms.toFixed(1)}ms`;
  }
  return `${(ms / 1000).toFixed(2)}s`;
}

const app = express();
const PORT = process.env.PORT || 3000;

// Determine app directory (handles pkg-packaged binary)
const isPackaged = !!process.pkg;
const appDir = isPackaged ? path.dirname(process.execPath) : __dirname;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(appDir, 'public'), {
  setHeaders: (res, path) => {
    if (path.endsWith('.js') || path.endsWith('.css') || path.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
  }
}));

// Import AI providers
const { getAIResponse, getAIResponseStream } = require('./ai-providers');

// Global state for active Chroma collection
let activeChroma = {
  path: null,
  collectionName: null,
  tempDir: null
};

// Multer setup for file uploads
const upload = multer({ dest: os.tmpdir() });

// Helper: run Python bridge
function resolvePythonCommand() {
  // 1. Check for PyInstaller-bundled bridge executable
  const bundledBridge = path.join(appDir, 'chroma_bridge');
  if (fs.existsSync(bundledBridge)) {
      return { cmd: bundledBridge, args: [] };
  }

  // 2. Check for local venv Python
  const venvPython = path.join(appDir, '.chroma-venv', 'bin', 'python');
  if (fs.existsSync(venvPython)) {
      const scriptPath = path.join(appDir, 'chroma_bridge.py');
      return { cmd: venvPython, args: [scriptPath] };
  }

  // 3. Fallback to system python3 (macOS ships with this)
  const scriptPath = path.join(appDir, 'chroma_bridge.py');
  return { cmd: 'python3', args: [scriptPath] };
}

// Persistent Python bridge worker (keeps the reranker model loaded in memory)
let bridgeWorker = null;
let bridgeWorkerStartPromise = null;

function stopBridgeWorker(reason) {
  if (!bridgeWorker) {
    return;
  }
  const worker = bridgeWorker;
  bridgeWorker = null;
  worker.killed = true;

  for (const { reject, timeout } of worker.pending.values()) {
    clearTimeout(timeout);
    reject(new Error(`Bridge worker stopped: ${reason}`));
  }
  worker.pending.clear();

  if (worker.proc && !worker.proc.killed) {
    worker.proc.kill('SIGTERM');
  }
}

function startBridgeWorker() {
  return new Promise((resolve, reject) => {
    const { cmd, args: baseArgs } = resolvePythonCommand();
    const proc = spawn(cmd, [...baseArgs, 'serve'], {
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const worker = {
      proc,
      pending: new Map(),
      stdoutBuffer: '',
      commandCounter: 0,
      killed: false
    };
    bridgeWorker = worker;

    proc.stdout.on('data', (data) => {
      worker.stdoutBuffer += data.toString();
      const lines = worker.stdoutBuffer.split('\n');
      worker.stdoutBuffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) {
          continue;
        }
        try {
          const msg = JSON.parse(line);
          if (msg.id && worker.pending.has(msg.id)) {
            const { resolve, reject, timeout } = worker.pending.get(msg.id);
            clearTimeout(timeout);
            worker.pending.delete(msg.id);
            if (msg.error) {
              reject(new Error(msg.error));
            } else {
              resolve(msg.result);
            }
          } else if (msg.status === 'ready') {
            console.log('[python-bridge] Worker ready');
          } else {
            console.log('[python-bridge]', line.trim());
          }
        } catch (e) {
          console.log('[python-bridge]', line.trim());
        }
      }
    });

    proc.stderr.on('data', (data) => {
      const s = data.toString();
      s.split('\n').forEach((line) => {
        if (line.trim()) {
          process.stderr.write(`[python-bridge] ${line.trim()}\n`);
        }
      });
    });

    proc.on('error', (err) => {
      console.error('Bridge worker failed to start:', err);
      stopBridgeWorker(err.message);
      reject(err);
    });

    proc.on('exit', (code, signal) => {
      if (worker.killed) {
        return;
      }
      console.error(`Bridge worker exited unexpectedly (code=${code}, signal=${signal})`);
      stopBridgeWorker(`exited with code ${code}`);
    });

    proc.on('spawn', () => {
      resolve();
    });
  });
}

async function ensureBridgeWorker() {
  if (bridgeWorker && bridgeWorker.proc && !bridgeWorker.proc.killed) {
    return;
  }
  if (bridgeWorkerStartPromise) {
    return bridgeWorkerStartPromise;
  }
  bridgeWorkerStartPromise = startBridgeWorker().finally(() => {
    bridgeWorkerStartPromise = null;
  });
  return bridgeWorkerStartPromise;
}

async function sendBridgeCommand(command, args, timeoutMs = 30000) {
  await ensureBridgeWorker();
  const worker = bridgeWorker;
  const id = `cmd-${++worker.commandCounter}`;
  const payload = JSON.stringify({ id, command, args });

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (worker.pending.has(id)) {
        worker.pending.delete(id);
      }
      stopBridgeWorker(`command ${command} timed out after ${timeoutMs}ms`);
      reject(new Error(`Python bridge command ${command} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    worker.pending.set(id, { resolve, reject, timeout });
    worker.proc.stdin.write(payload + '\n', (err) => {
      if (err) {
        clearTimeout(timeout);
        worker.pending.delete(id);
        reject(err);
      }
    });
  });
}

function runPythonBridge(args, timeoutMs = 30000) {
  if (!Array.isArray(args) || args.length === 0) {
    return Promise.reject(new Error('runPythonBridge requires a non-empty args array'));
  }
  return sendBridgeCommand(args[0], args.slice(1), timeoutMs);
}

// Clean up the worker when the Node process exits
function cleanupBridgeWorker() {
  stopBridgeWorker('server shutting down');
}
process.on('exit', cleanupBridgeWorker);
process.on('SIGINT', () => { cleanupBridgeWorker(); process.exit(0); });
process.on('SIGTERM', () => { cleanupBridgeWorker(); process.exit(0); });

// Helper: validate Chroma DB path
async function validateChromaDb(dbPath) {
  const result = await runPythonBridge(['validate', dbPath]);
  return result;
}

// Helper: clean up old temp directory
function cleanupOldTemp() {
  if (activeChroma.tempDir && fs.existsSync(activeChroma.tempDir)) {
    try {
      fs.rmSync(activeChroma.tempDir, { recursive: true, force: true });
    } catch (e) {
      console.error('Failed to cleanup old temp dir:', e.message);
    }
  }
}

// Helper: approximate token count (rough: 1 token ~ 4 chars)
function approximateTokens(text) {
  return Math.ceil(text.length / 4);
}

// Helper: build RAG context
async function buildRagContext(userMessage) {
  if (!activeChroma.path || !activeChroma.collectionName) {
    return null;
  }

  const ragStart = performance.now();
  console.log(`[RAG] Building context for collection "${activeChroma.collectionName}"...`);

  try {
    // Query collection. Allow extra time because the first query may need to
    // load the reranker model from disk.
    const queryStart = performance.now();
    const queryResult = await runPythonBridge([
      'query', activeChroma.path, activeChroma.collectionName, userMessage, '3'
    ], 120000);
    console.log(`[RAG] Chroma query finished in ${formatDuration(performance.now() - queryStart)}`);

    if (!queryResult.success) {
      console.error('RAG query error:', queryResult.error);
      return null;
    }

    const { documents, metadatas, ids } = queryResult.results;

    if (!documents || documents.length === 0) {
      return null;
    }

    // Collect all IDs to fetch, including prev/next
    const allIds = new Set();
    const mainIds = [];

    ids.forEach((id, idx) => {
      allIds.add(id);
      mainIds.push(id);
    });

    // Collect prev_id and next_id from metadata
    const extraIds = [];
    if (metadatas) {
      metadatas.forEach((meta) => {
        if (meta) {
          if (meta.prev_id && !allIds.has(meta.prev_id)) {
            allIds.add(meta.prev_id);
            extraIds.push(meta.prev_id);
          }
          if (meta.next_id && !allIds.has(meta.next_id)) {
            allIds.add(meta.next_id);
            extraIds.push(meta.next_id);
          }
        }
      });
    }

    // Fetch extra documents
    let extraDocs = [];
    let extraMetas = [];
    let extraDocIds = [];

    if (extraIds.length > 0) {
      const getStart = performance.now();
      const getResult = await runPythonBridge([
        'get', activeChroma.path, activeChroma.collectionName, JSON.stringify(extraIds)
      ]);
      console.log(`[RAG] Fetch related documents finished in ${formatDuration(performance.now() - getStart)}`);
      if (getResult.success) {
        extraDocs = getResult.results.documents || [];
        extraMetas = getResult.results.metadatas || [];
        extraDocIds = getResult.results.ids || [];
      }
    }

    // Combine all documents
    const allDocuments = [];
    ids.forEach((id, idx) => {
      allDocuments.push({
        id,
        document: documents[idx],
        metadata: metadatas ? metadatas[idx] : null,
        source: 'query'
      });
    });
    extraDocIds.forEach((id, idx) => {
      allDocuments.push({
        id,
        document: extraDocs[idx],
        metadata: extraMetas ? extraMetas[idx] : null,
        source: 'related'
      });
    });

    // Deduplicate by ID
    const seenIds = new Set();
    const uniqueDocuments = [];
    allDocuments.forEach((item) => {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        uniqueDocuments.push(item);
      }
    });

    // Sort by chapter_num if present, otherwise keep query order first then related
    uniqueDocuments.sort((a, b) => {
      const aChapter = a.metadata && a.metadata.chapter_num != null ? Number(a.metadata.chapter_num) : Infinity;
      const bChapter = b.metadata && b.metadata.chapter_num != null ? Number(b.metadata.chapter_num) : Infinity;
      if (aChapter !== bChapter) {
        return aChapter - bChapter;
      }
      // Keep query results before related if same chapter
      if (a.source === 'query' && b.source === 'related') return -1;
      if (a.source === 'related' && b.source === 'query') return 1;
      return 0;
    });

    // Build context block with token budget
    const TOKEN_BUDGET = 1500;
    let contextParts = [];
    let currentTokens = 0;

    for (const item of uniqueDocuments) {
      const text = (item.metadata && item.metadata.raw_text) || item.document || '';
      if (!text.trim()) continue;

      const textTokens = approximateTokens(text);
      if (currentTokens + textTokens > TOKEN_BUDGET && contextParts.length > 0) {
        break;
      }

      contextParts.push(text.trim());
      currentTokens += textTokens;
    }

    if (contextParts.length === 0) {
      console.log(`[RAG] No usable context assembled after ${formatDuration(performance.now() - ragStart)}`);
      return null;
    }

    const context = contextParts.join('\n\n---\n\n');
    console.log(`[RAG] Context built in ${formatDuration(performance.now() - ragStart)} (${currentTokens} tokens, ${contextParts.length} passages)`);
    return context;
  } catch (error) {
    console.error('RAG context building error:', error.message);
    return null;
  }
}

// Routes
app.get('/api/providers', (req, res) => {
  const providers = [
    { id: 'deepseek', name: 'DeepSeek', description: 'DeepSeek AI model' },
    { id: 'kimi', name: 'Kimi', description: 'Moonshot AI Kimi models' },
    { id: 'qwen', name: 'Qwen', description: 'Alibaba Qwen models' }
  ];
  res.json(providers);
});

// Get current Chroma status
app.get('/api/chroma/status', (req, res) => {
  res.json({
    active: !!activeChroma.collectionName,
    collectionName: activeChroma.collectionName
  });
});

// Upload and validate Chroma DB (zip or folder)
app.post('/api/chroma/upload', upload.any(), async (req, res) => {
  try {
    const files = req.files;
    if (!files || files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded' });
    }

    // Create temp directory for this upload
    const uploadTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chroma-upload-'));
    const targetDir = path.join(uploadTempDir, 'chroma_db');
    fs.mkdirSync(targetDir, { recursive: true });

    const firstFile = files[0];
    const isZip = firstFile.originalname.toLowerCase().endsWith('.zip') ||
                  (firstFile.mimetype === 'application/zip');

    if (isZip && files.length === 1) {
      // Extract zip
      const zip = new AdmZip(firstFile.path);
      zip.extractAllTo(targetDir, true);
    } else {
      // Reconstruct folder structure from uploaded files
      files.forEach((file) => {
        // Multer preserves originalname; for folders, webkitRelativePath may be in fieldname or we reconstruct
        const relativePath = file.originalname;
        const destPath = path.join(targetDir, relativePath);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.copyFileSync(file.path, destPath);
      });
    }

    // Clean up multer temp files
    files.forEach((file) => {
      try { fs.unlinkSync(file.path); } catch (e) {}
    });

    // Validate using Python bridge (handles nested directories internally)
    const validation = await validateChromaDb(targetDir);

    if (!validation.valid) {
      // Clean up
      fs.rmSync(uploadTempDir, { recursive: true, force: true });
      return res.status(400).json({
        error: "This doesn't look like a Chroma DB. Expected chroma.sqlite3 or a persistent_client directory.",
        details: validation.error
      });
    }

    const dbRoot = validation.dbRoot || targetDir;

    // Clean up any previous active DB
    cleanupOldTemp();

    // Set as new active path (but not connected yet)
    activeChroma = {
      path: dbRoot,
      collectionName: null,
      tempDir: uploadTempDir
    };

    res.json({
      success: true,
      collections: validation.collections
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Upload failed', details: error.message });
  }
});

// List collections in active DB
app.get('/api/chroma/collections', async (req, res) => {
  if (!activeChroma.path) {
    return res.status(400).json({ error: 'No active Chroma DB' });
  }

  try {
    const result = await runPythonBridge(['list_collections', activeChroma.path]);
    if (!result.success) {
      return res.status(500).json({ error: result.error });
    }
    res.json(result.collections);
  } catch (error) {
    console.error('List collections error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Connect to a collection
app.post('/api/chroma/connect', async (req, res) => {
  const { collectionName } = req.body;
  if (!collectionName) {
    return res.status(400).json({ error: 'Collection name required' });
  }
  if (!activeChroma.path) {
    return res.status(400).json({ error: 'No active Chroma DB' });
  }

  try {
    // Verify collection exists and has data
    const countResult = await runPythonBridge(['count', activeChroma.path, collectionName]);
    if (!countResult.success) {
      return res.status(400).json({ error: countResult.error });
    }
    if (countResult.count === 0) {
      return res.status(400).json({ error: 'This collection has no data.' });
    }

    activeChroma.collectionName = collectionName;
    res.json({ success: true, collectionName, count: countResult.count });
  } catch (error) {
    console.error('Connect error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Disconnect / unload
app.post('/api/chroma/disconnect', (req, res) => {
  cleanupOldTemp();
  activeChroma = { path: null, collectionName: null, tempDir: null };
  res.json({ success: true });
});

// Chat endpoint with RAG integration (streaming)
app.post('/api/chat', async (req, res) => {
  const reqId = generateRequestId();
  const reqStart = performance.now();

  try {
    const { message, provider = 'deepseek', systemPrompt } = req.body;

    console.log(`[chat:${reqId}] Request received (provider=${provider}, messageLength=${message ? message.length : 0})`);

    if (!message) {
      console.log(`[chat:${reqId}] Rejected: empty message`);
      return res.status(400).json({ error: 'Message is required' });
    }

    let finalSystemPrompt = systemPrompt || 'You are a helpful assistant.';

    // RAG: query active collection if available
    const ragStart = performance.now();
    if (activeChroma.collectionName) {
      const context = await buildRagContext(message);
      if (context) {
        const personaInstruction = "Base your responses on the provided passages. Mirror the author's voice and reasoning. If the passages don't address the topic, say so.";
        finalSystemPrompt = `${finalSystemPrompt}\n\nRelevant passages:\n${context}\n\n${personaInstruction}`;
      }
    }
    console.log(`[chat:${reqId}] RAG step finished in ${formatDuration(performance.now() - ragStart)} (collection=${activeChroma.collectionName || 'none'})`);

    // Set up SSE streaming
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const streamStart = performance.now();
    console.log(`[chat:${reqId}] Starting AI stream...`);
    const stream = getAIResponseStream(message, provider, finalSystemPrompt);
    let chunkCount = 0;
    let firstChunkTime = null;
    for await (const chunk of stream) {
      if (firstChunkTime === null) {
        firstChunkTime = performance.now();
        console.log(`[chat:${reqId}] First AI chunk after ${formatDuration(firstChunkTime - streamStart)}`);
      }
      chunkCount++;
      res.write(`data: ${JSON.stringify({ chunk }) }\n\n`);
      if (res.flush) res.flush();
    }
    const streamElapsed = performance.now() - streamStart;
    console.log(`[chat:${reqId}] AI stream finished in ${formatDuration(streamElapsed)} (${chunkCount} chunks)`);
    console.log(`[chat:${reqId}] Total request handled in ${formatDuration(performance.now() - reqStart)}`);
    res.write(`data: ${JSON.stringify({ done: true }) }\n\n`);
    if (res.flush) res.flush();
    res.end();

  } catch (error) {
    console.error(`[chat:${reqId}] Chat error after ${formatDuration(performance.now() - reqStart)}:`, error);
    if (!res.headersSent) {
      res.status(500).json({
        error: 'Failed to get response from AI provider',
        details: error.message
      });
    } else {
      res.write(`data: ${JSON.stringify({ error: error.message }) }\n\n`);
      res.end();
    }
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Chat interface available at http://localhost:${PORT}/index.html`);
});
