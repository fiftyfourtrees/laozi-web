# AI Chat WebApp

A simple chat web application that allows you to chat with different AI providers, starting with DeepSeek as the default provider.

## Features

- **Multiple AI Providers**: Switch between DeepSeek, OpenAI GPT, Claude, and Ollama
- **Clean UI**: Modern, responsive interface with smooth animations
- **Real-time Chat**: Interactive chat interface with message history
- **Copy to Clipboard**: Click on any message to copy it
- **Provider Switching**: Easily switch between different AI providers
- **API Key Management**: Secure configuration for different providers
- **Local RAG with Reranking**: Load a ChromaDB collection and rerank results with `BGE-reranker-v2-m3` (Apple Silicon MPS accelerated)

## Setup Instructions

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure API Keys

Copy the example environment file and add your API keys:

```bash
cp env.example .env
```

Edit the `.env` file and add your API keys:

```env
# DeepSeek API Key (get from https://platform.deepseek.com/)
DEEPSEEK_API_KEY=your_deepseek_api_key_here

# OpenAI API Key (optional)
OPENAI_API_KEY=your_openai_api_key_here

# Anthropic API Key (optional)
ANTHROPIC_API_KEY=your_anthropic_api_key_here

# Server Port
PORT=3000
```

### 3. Start the Server

```bash
npm start
```

For development with auto-reload:

```bash
npm run dev
```

### 4. Open the Application

Open your browser and navigate to:
```
http://localhost:3000
```

## Available AI Providers

### 1. **DeepSeek** (Default)
- Uses the DeepSeek API
- Requires: DeepSeek API key
- Model: `deepseek-chat`

### 2. **OpenAI GPT**
- Uses the OpenAI API
- Requires: OpenAI API key
- Model: `gpt-3.5-turbo`

### 3. **Claude** (Anthropic)
- Placeholder implementation
- Requires: Anthropic SDK and API key
- Note: You'll need to install the Anthropic SDK and update the code

### 4. **Ollama**
- Local Ollama installation
- Requires: Ollama running on `localhost:11434`
- Model: `llama2` (default)

## RAG Pipeline & Reranker

The app supports Retrieval-Augmented Generation (RAG) by loading a local ChromaDB collection:

1. **Embedding / retrieval** — Uses **Ollama** with the `bge-m3:latest` embedding model to find candidate passages.  
   You still need Ollama running locally for this step.
2. **Reranking** — The candidates are then re-ranked by **BGE-reranker-v2-m3**, loaded directly through Python/Hugging Face (not through Ollama).  
   On Apple Silicon this runs on the **MPS (Metal Performance Shaders)** backend for GPU acceleration.
3. **Context building** — The top reranked passages (plus their prev/next neighbours if present) are injected into the system prompt.

### Do I need Ollama for the reranker?

No. Ollama is only used for the embedding step (`bge-m3:latest`). The reranker is a separate cross-encoder model that is downloaded from Hugging Face on first use and executed locally by the Python bridge.

### Reranker settings

You can tweak the reranker in your `.env` file:

```env
# Enable/disable reranking (default: true)
RERANKER_ENABLED=true

# Model name or path (default: BAAI/bge-reranker-v2-m3)
RERANKER_MODEL=BAAI/bge-reranker-v2-m3

# Device: 'mps' for Apple Silicon GPU, 'cpu' to force CPU (default: auto)
RERANKER_DEVICE=mps

# Skip Hugging Face hub connectivity checks and use only the locally cached model.
# Set this if RAG queries hang or time out while trying to reach huggingface.co.
RERANKER_OFFLINE=true
```

### First-run download

The first time a ChromaDB collection is queried, the app downloads the reranker model from Hugging Face. The model is cached in `~/.cache/huggingface/hub` and reused afterwards. Download size is roughly 500–700 MB.

If Hugging Face is slow or unreachable from your location, use a mirror by setting the environment variable before starting the app:

```bash
export HF_ENDPOINT=https://hf-mirror.com
npm start
```

## Project Structure

```
├── server.js              # Express server
├── ai-providers.js        # AI provider implementations
├── chroma_bridge.py       # Python bridge for ChromaDB + BGE reranker
├── package.json           # Dependencies
├── env.example            # Environment variables template
├── requirements.txt       # Python dependencies for packaging
├── scripts/
│   └── build-mac.sh       # macOS packaging script
├── public/                # Frontend files
│   ├── index.html
│   ├── styles.css
│   └── script.js
└── README.md              # This file
```

## API Endpoints

- `GET /api/providers` - Get list of available AI providers
- `POST /api/chat` - Send a message to the selected AI provider
  ```json
  {
    "message": "Your message here",
    "provider": "deepseek"
  }
  ```

## Adding New AI Providers

To add a new AI provider:

1. Add the provider to the providers list in `server.js`
2. Implement the provider in `ai-providers.js`
3. Add the provider icon and name in `public/script.js`

## Troubleshooting

### API Key Issues
- Ensure your API keys are correctly set in the `.env` file
- Check that the API keys have sufficient credits/permissions

### Ollama Not Working
- Make sure Ollama is installed and running
- Check that Ollama is accessible at `http://localhost:11434`
- Verify that you have models downloaded (e.g., `ollama pull llama2`)

### Server Not Starting
- Check if port 3000 is already in use
- Verify Node.js and npm are installed
- Check the console for error messages

## Development

### Prerequisites
- Node.js 16+
- npm or yarn

### Running Tests
(Add test instructions when tests are implemented)

## Packaging for Distribution (macOS)

You can package this app into a **self-contained zip** that runs on another Mac without requiring Node.js or Python to be pre-installed.

### Why This Is Needed

This app uses two runtimes:
- **Node.js** — for the web server
- **Python** — for the ChromaDB bridge (`chroma_bridge.py`)

Python virtual environments are **not portable** (they contain hardcoded absolute paths), so we can't simply zip the `.chroma-venv` folder. The packaging script solves this by:
1. Bundling a **portable Node.js binary** (official, statically linked)
2. Shipping the app code with trimmed `node_modules`
3. Auto-creating the Python virtual environment **on first run** using macOS's built-in `python3`

### Build Instructions

#### Build for the Mac you are on

```bash
npm run package
```

This detects your Mac's architecture (Apple Silicon or Intel) and creates the appropriate zip.

#### Build for an Intel Mac (from any Mac)

```bash
npm run package:intel
```

All JavaScript dependencies in this app are pure JS, so you can safely build an Intel (`x64`) package from an Apple Silicon (`arm64`) Mac (or vice versa). The only architecture-specific piece is the Node.js binary, which the script downloads automatically.

#### Build both versions at once

```bash
npm run package:both
```

### Output

After building, you'll find zip files in the `dist/` folder:

```
dist/
  ├── chat-webapp-mac-arm64.zip   # For Apple Silicon Macs (M1/M2/M3/M4)
  └── chat-webapp-mac-x64.zip     # For Intel Macs
```

Each zip contains a folder with everything needed:
- `node/` — portable Node.js runtime
- `node_modules/` — trimmed JS dependencies (~30 MB)
- `public/` — frontend files
- `server.js`, `ai-providers.js`, `chroma_bridge.py` — app code
- `run.sh` — Terminal launcher
- `Run.command` — double-clickable launcher for Finder
- `requirements.txt` — Python packages to install on first run

### Recipient Instructions

1. **Unzip** the file
2. **Double-click `Run.command`** (or run `./run.sh` in Terminal)
3. **First run only**: macOS will create `.chroma-venv` and install Python packages (including PyTorch and the BGE reranker dependencies). This takes a few minutes. You'll see a notification when it's done.
4. Your **browser opens automatically** to `http://localhost:3000`

The `.chroma-venv` folder is reused on subsequent launches, so startup is instant after the first run.

### What the Recipient Needs

- **macOS** with `python3` (included on all modern Macs)
- No Node.js installation required
- No Python package installation required
- Same Mac architecture as the build target (arm64 vs x64)

### Troubleshooting the Packaged App

**"App can't be opened" / Gatekeeper warning**
- Right-click `Run.command` and choose **Open**.
- Or go to **System Settings → Privacy & Security** and allow it.

**"python3 not found"**
- macOS includes `python3` by default. If it's missing, install Xcode Command Line Tools:
  ```bash
  xcode-select --install
  ```

**Port 3000 already in use**
- Change the port in the `.env` file:
  ```env
  PORT=3001
  ```

**Chroma DB not loading / RAG query times out**
- Make sure the `.chroma-venv` finished installing on first run.
- You can delete `.chroma-venv` to force a fresh setup.
- If queries hang with "Python bridge timed out", the reranker may be stuck trying to reach Hugging Face. Set `RERANKER_OFFLINE=true` in `.env` to use only the locally cached model.
- Ensure Ollama is running at `http://localhost:11434` and the `bge-m3:latest` model is available.

**Reset everything**
- Delete `.chroma-venv` and `.env` inside the app folder, then run again.

## License

MIT

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## Support

For issues and feature requests, please create an issue in the GitHub repository.# laozi-web
# laozi-web
# laozi-web
