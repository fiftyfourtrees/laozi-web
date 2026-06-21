#!/usr/bin/env python3
"""
ChromaDB Python bridge for Node.js backend.
Handles all ChromaDB operations using the official chromadb Python package.
"""
import sys
import json
import os
import time


def _format_ms(ms):
    if ms < 1000:
        return f"{ms:.1f}ms"
    return f"{ms / 1000:.2f}s"

# Lazy-loaded BGE reranker model
_reranker = None
RERANKER_MODEL_DEFAULT = "BAAI/bge-reranker-v2-m3"
RERANKER_INITIAL_N_DEFAULT = 5  # Candidates to fetch before reranking (was 10; lowered for speed)
RERANKER_BATCH_SIZE_DEFAULT = 1  # Smaller batches avoid long MPS stalls on long passages


def get_reranker():
    """Lazy-load the BGE reranker, using Apple Silicon MPS when available.

    Tries to load the model from the local Hugging Face cache first. This avoids
    long hangs when the Hugging Face hub is slow or unreachable, which is the
    most common cause of RAG query timeouts. If the model is not cached locally,
    it falls back to downloading it (unless RERANKER_OFFLINE=true).
    """
    global _reranker
    if _reranker is not None:
        return _reranker

    load_start = time.time()
    model_name = os.environ.get("RERANKER_MODEL", RERANKER_MODEL_DEFAULT)
    print(f"[chroma_bridge] Loading reranker model '{model_name}'...", file=sys.stderr, flush=True)

    try:
        from sentence_transformers import CrossEncoder
        import torch
    except ImportError as e:
        raise RuntimeError(
            "Reranker dependencies are missing. "
            "Install them with: pip install torch sentence-transformers"
        ) from e

    model_name = os.environ.get("RERANKER_MODEL", RERANKER_MODEL_DEFAULT)
    device = os.environ.get("RERANKER_DEVICE", "")
    offline_only = os.environ.get("RERANKER_OFFLINE", "").lower() == "true"

    if not device:
        # Auto-select Apple Silicon GPU (MPS) when available, otherwise CPU.
        # Intel Mac GPUs are not supported by PyTorch, so CPU is the only option there.
        device = "mps" if torch.backends.mps.is_available() else "cpu"

    print(f"[chroma_bridge] Selected reranker device: {device}", file=sys.stderr, flush=True)

    # Load offline first to avoid hanging on HF hub connectivity checks.
    try:
        _reranker = CrossEncoder(model_name, device=device, local_files_only=True)
        elapsed = (time.time() - load_start) * 1000
        print(f"[chroma_bridge] Reranker loaded from local cache in {_format_ms(elapsed)}", file=sys.stderr, flush=True)
        return _reranker
    except Exception as offline_err:
        if offline_only:
            raise RuntimeError(
                f"Reranker model '{model_name}' is not available in the local "
                f"Hugging Face cache and RERANKER_OFFLINE=true. "
                f"Original error: {offline_err}"
            ) from offline_err

        # Fall back to online download on first run.
        try:
            _reranker = CrossEncoder(model_name, device=device)
            elapsed = (time.time() - load_start) * 1000
            print(f"[chroma_bridge] Reranker downloaded/loaded in {_format_ms(elapsed)}", file=sys.stderr, flush=True)
            return _reranker
        except Exception as online_err:
            elapsed = (time.time() - load_start) * 1000
            print(f"[chroma_bridge] Reranker failed after {_format_ms(elapsed)}", file=sys.stderr, flush=True)
            raise RuntimeError(
                f"Failed to load reranker model '{model_name}' from local cache "
                f"and from Hugging Face hub. Local error: {offline_err}. "
                f"Online error: {online_err}"
            ) from online_err


def rerank_documents(query, documents, top_k=3):
    """Rerank documents for a query and return the indices of the top-k docs."""
    if not documents:
        return []

    reranker = get_reranker()
    pairs = [[query, doc] for doc in documents]
    batch_size = int(os.environ.get("RERANKER_BATCH_SIZE", RERANKER_BATCH_SIZE_DEFAULT))

    predict_start = time.time()
    print(f"[chroma_bridge] Reranking {len(pairs)} passage(s) (batch_size={batch_size})...", file=sys.stderr, flush=True)
    scores = reranker.predict(pairs, batch_size=batch_size, show_progress_bar=False)
    elapsed = (time.time() - predict_start) * 1000
    print(f"[chroma_bridge] Reranking finished in {_format_ms(elapsed)}", file=sys.stderr, flush=True)

    scored = list(enumerate(scores))
    scored.sort(key=lambda x: x[1], reverse=True)
    return [idx for idx, _ in scored[:top_k]]


def validate_db(path):
    """Validate a Chroma DB path and return collections."""
    import chromadb
    import os

    def try_open(p):
        if not os.path.exists(os.path.join(p, 'chroma.sqlite3')):
            return None
        try:
            client = chromadb.PersistentClient(path=p)
            collections = client.list_collections()
            return {
                "valid": True,
                "collections": [c.name for c in collections],
                "dbRoot": p
            }
        except Exception as e:
            return {"valid": False, "error": str(e)}

    result = try_open(path)
    if result:
        return result

    # If direct path fails, try single subdirectory (common with zip extractions)
    try:
        entries = os.listdir(path)
        if len(entries) == 1:
            sub = os.path.join(path, entries[0])
            if os.path.isdir(sub):
                result = try_open(sub)
                if result:
                    return result
    except Exception:
        pass

    return {
        "valid": False,
        "error": "This doesn't look like a Chroma DB. Expected chroma.sqlite3 or a persistent_client directory."
    }


def list_collections(path):
    """List collections in a Chroma DB."""
    try:
        import chromadb
        client = chromadb.PersistentClient(path=path)
        collections = client.list_collections()
        return {
            "success": True,
            "collections": [{"name": c.name} for c in collections]
        }
    except Exception as e:
        return {
            "success": False,
            "error": str(e)
        }


def query_collection(path, collection_name, query_text, n_results=3):
    """Query a collection using Ollama embeddings (bge-m3:latest) and rerank with BGE-reranker-v2-m3."""
    total_start = time.time()
    print(f"[chroma_bridge] Starting query for collection '{collection_name}'", file=sys.stderr, flush=True)

    try:
        import chromadb
        from chromadb.utils.embedding_functions.ollama_embedding_function import OllamaEmbeddingFunction

        ollama_ef = OllamaEmbeddingFunction(
            url="http://localhost:11434",
            model_name="bge-m3:latest",
        )

        client = chromadb.PersistentClient(path=path)
        collection = client.get_collection(
            name=collection_name,
            embedding_function=ollama_ef,
        )

        # Fetch more candidates than we need so the reranker has material to work with
        initial_n_env = os.environ.get("RERANKER_INITIAL_N", "")
        initial_n_default = max(n_results, RERANKER_INITIAL_N_DEFAULT)
        initial_n = int(initial_n_env) if initial_n_env.isdigit() else initial_n_default
        query_start = time.time()
        results = collection.query(query_texts=[query_text], n_results=initial_n)
        query_elapsed = (time.time() - query_start) * 1000
        print(f"[chroma_bridge] Chroma/Ollama query returned {len(results.get('documents', [[]])[0])} candidates in {_format_ms(query_elapsed)}", file=sys.stderr, flush=True)

        documents = results.get("documents", [[]])[0]
        metadatas = results.get("metadatas", [[]])[0]
        ids = results.get("ids", [[]])[0]
        distances = results.get("distances", [[]])[0]

        rerank_enabled = os.environ.get("RERANKER_ENABLED", "false").lower() != "false"
        if rerank_enabled and len(documents) > n_results:
            try:
                # Prefer raw_text from metadata, fall back to the stored document
                texts = [
                    (metadatas[i].get("raw_text") if metadatas[i] else None) or documents[i]
                    for i in range(len(documents))
                ]
                top_indices = rerank_documents(query_text, texts, top_k=n_results)

                documents = [documents[i] for i in top_indices]
                metadatas = [metadatas[i] for i in top_indices]
                ids = [ids[i] for i in top_indices]
                distances = [distances[i] for i in top_indices]
            except Exception as rerank_err:
                # If reranking fails, log and fall back to the original vector ranking
                print(json.dumps({
                    "warning": f"Reranking failed, using vector ranking: {rerank_err}"
                }), file=sys.stderr)
                documents = documents[:n_results]
                metadatas = metadatas[:n_results]
                ids = ids[:n_results]
                distances = distances[:n_results]
        else:
            # No reranking requested or not enough candidates
            documents = documents[:n_results]
            metadatas = metadatas[:n_results]
            ids = ids[:n_results]
            distances = distances[:n_results]

        total_elapsed = (time.time() - total_start) * 1000
        print(f"[chroma_bridge] Query completed in {_format_ms(total_elapsed)} (returning {len(documents)} documents)", file=sys.stderr, flush=True)
        return {
            "success": True,
            "results": {
                "documents": documents,
                "metadatas": metadatas,
                "ids": ids,
                "distances": distances
            }
        }
    except Exception as e:
        total_elapsed = (time.time() - total_start) * 1000
        print(f"[chroma_bridge] Query failed after {_format_ms(total_elapsed)}: {e}", file=sys.stderr, flush=True)
        return {
            "success": False,
            "error": str(e)
        }


def get_documents(path, collection_name, ids):
    """Get documents by IDs."""
    try:
        import chromadb
        client = chromadb.PersistentClient(path=path)
        collection = client.get_collection(name=collection_name)
        results = collection.get(ids=ids)
        return {
            "success": True,
            "results": {
                "documents": results.get("documents", []),
                "metadatas": results.get("metadatas", []),
                "ids": results.get("ids", [])
            }
        }
    except Exception as e:
        return {
            "success": False,
            "error": str(e)
        }


def count_collection(path, collection_name):
    """Get count of documents in a collection."""
    try:
        import chromadb
        client = chromadb.PersistentClient(path=path)
        collection = client.get_collection(name=collection_name)
        count = collection.count()
        return {
            "success": True,
            "count": count
        }
    except Exception as e:
        return {
            "success": False,
            "error": str(e)
        }


def execute_command(command, args):
    """Execute a single bridge command and return its result dict."""
    if command == "validate":
        if len(args) < 1:
            return {"error": "Path required"}
        return validate_db(args[0])

    if command == "list_collections":
        if len(args) < 1:
            return {"error": "Path required"}
        return list_collections(args[0])

    if command == "query":
        if len(args) < 4:
            return {"error": "Path, collection name, and query text required"}
        return query_collection(args[0], args[1], args[2], int(args[3]))

    if command == "get":
        if len(args) < 4:
            return {"error": "Path, collection name, and IDs required"}
        return get_documents(args[0], args[1], json.loads(args[2]))

    if command == "count":
        if len(args) < 2:
            return {"error": "Path and collection name required"}
        return count_collection(args[0], args[1])

    return {"error": f"Unknown command: {command}"}


def serve():
    """Run a persistent JSON-lines worker over stdin/stdout.

    Each input line: {"id": <str>, "command": <str>, "args": [...]}
    Each output line: {"id": <str>, "result": {...}} or {"id": <str>, "error": <str>}
    """
    print(json.dumps({"status": "ready"}), file=sys.stderr, flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            req = json.loads(line)
            req_id = req.get("id", "unknown")
            command = req["command"]
            args = req.get("args", [])
        except Exception as e:
            print(json.dumps({"id": None, "error": f"Invalid request: {e}"}), flush=True)
            continue

        try:
            result = execute_command(command, args)
            print(json.dumps({"id": req_id, "result": result}), flush=True)
        except Exception as e:
            print(json.dumps({"id": req_id, "error": str(e)}), flush=True)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No command specified"}))
        sys.exit(1)

    command = sys.argv[1]

    if command == "serve":
        serve()
        return

    result = execute_command(command, sys.argv[2:])
    if "error" in result:
        print(json.dumps(result))
        sys.exit(1)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
