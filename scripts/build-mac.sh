#!/bin/bash
set -e

cd "$(dirname "$0")/.."

# Parse arguments
BUILD_INTEL=false
BUILD_ARM64=false
BUILD_BOTH=false

for arg in "$@"; do
  case $arg in
    --intel)
      BUILD_INTEL=true
      shift
      ;;
    --arm64)
      BUILD_ARM64=true
      shift
      ;;
    --both)
      BUILD_BOTH=true
      shift
      ;;
    --help|-h)
      echo "Usage: $0 [--intel|--arm64|--both]"
      echo ""
      echo "Options:"
      echo "  (no args)   Build for the current Mac architecture"
      echo "  --intel     Build for Intel Macs (x64)"
      echo "  --arm64     Build for Apple Silicon Macs (arm64)"
      echo "  --both      Build for both Intel and Apple Silicon"
      echo ""
      echo "Examples:"
      echo "  $0                    # Build for this Mac"
      echo "  $0 --intel            # Build for Intel Macs"
      echo "  $0 --both             # Build both versions"
      exit 0
      ;;
  esac
done

# Default to current architecture if none specified
if [ "$BUILD_INTEL" = false ] && [ "$BUILD_ARM64" = false ] && [ "$BUILD_BOTH" = false ]; then
  CURRENT_ARCH=$(uname -m)
  if [ "$CURRENT_ARCH" = "arm64" ]; then
    BUILD_ARM64=true
  else
    BUILD_INTEL=true
  fi
fi

if [ "$BUILD_BOTH" = true ]; then
  BUILD_INTEL=true
  BUILD_ARM64=true
fi

NODE_VERSION="v20.20.2"

echo "========================================"
echo "Building macOS standalone package"
echo "Node.js version: $NODE_VERSION"
echo "========================================"

# Build function
build_for_arch() {
  local ARCH=$1
  local NODE_ARCH
  local BINARY_NAME
  local ZIP_NAME

  if [ "$ARCH" = "arm64" ]; then
    NODE_ARCH="darwin-arm64"
    BINARY_NAME="chat-webapp-mac-arm64"
    ZIP_NAME="chat-webapp-mac-arm64.zip"
  else
    NODE_ARCH="darwin-x64"
    BINARY_NAME="chat-webapp-mac-x64"
    ZIP_NAME="chat-webapp-mac-x64.zip"
  fi

  echo ""
  echo "----------------------------------------"
  echo "Building for: $ARCH"
  echo "----------------------------------------"

  NODE_TARBALL="node-${NODE_VERSION}-${NODE_ARCH}.tar.gz"
  NODE_URL="https://nodejs.org/dist/${NODE_VERSION}/${NODE_TARBALL}"

  # Download Node.js portable binary if not cached
  NODE_CACHE="dist/.node-cache/${NODE_TARBALL}"
  if [ -f "$NODE_CACHE" ]; then
    echo "Using cached Node.js binary..."
  else
    echo "Downloading portable Node.js binary for $ARCH..."
    mkdir -p "dist/.node-cache"
    curl -L -o "$NODE_CACHE" "$NODE_URL"
  fi

  # Extract Node.js
  echo "Extracting Node.js..."
  rm -rf "dist/node-${ARCH}"
  mkdir -p "dist/node-${ARCH}"
  tar -xzf "$NODE_CACHE" -C "dist/node-${ARCH}" --strip-components=1

  # Create distribution folder structure
  DIST_FOLDER="dist/${BINARY_NAME}"
  rm -rf "$DIST_FOLDER"
  mkdir -p "$DIST_FOLDER"

  echo "Assembling distribution folder..."

  # Copy Node runtime
  cp -R "dist/node-${ARCH}" "$DIST_FOLDER/node"

  # Copy app source
  cp server.js ai-providers.js chroma_bridge.py requirements.txt env.example README.md "$DIST_FOLDER/"

  # Copy node_modules (exclude huge/unused things)
  cp -R node_modules "$DIST_FOLDER/"
  # Remove unused heavy packages (the app uses Python bridge for Chroma, not JS client)
  rm -rf "$DIST_FOLDER/node_modules/faiss-node"
  rm -rf "$DIST_FOLDER/node_modules/onnxruntime-node"
  rm -rf "$DIST_FOLDER/node_modules/onnxruntime-web"
  rm -rf "$DIST_FOLDER/node_modules/@huggingface"
  rm -rf "$DIST_FOLDER/node_modules/chromadb-js-bindings-darwin-arm64"
  rm -rf "$DIST_FOLDER/node_modules/chromadb-js-bindings-darwin-x64"
  rm -rf "$DIST_FOLDER/node_modules/@img"
  rm -rf "$DIST_FOLDER/node_modules/chromadb"
  rm -rf "$DIST_FOLDER/node_modules/@chroma-core"
  rm -rf "$DIST_FOLDER/node_modules/sharp"
  rm -rf "$DIST_FOLDER/node_modules/fsevents"  # native file watcher, unused

  # Copy frontend
  cp -R public "$DIST_FOLDER/"

  # Create launcher scripts
  cat > "$DIST_FOLDER/run.sh" << 'EOF'
#!/bin/bash
# Launcher for AI Chat WebApp
set -e

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

# Check for .env
if [ ! -f ".env" ]; then
    if [ -f "env.example" ]; then
        cp env.example .env
        echo ""
        echo "========================================"
        echo "Created .env from template."
        echo "Please edit .env to add your API keys."
        echo "========================================"
        echo ""
    fi
fi

# Setup Python environment if needed
if [ ! -d ".chroma-venv" ]; then
    echo "First run: setting up Python environment..."
    if ! command -v python3 &> /dev/null; then
        echo "ERROR: python3 is required but not found."
        echo "macOS usually includes python3. If missing, install Xcode Command Line Tools:"
        echo "  xcode-select --install"
        exit 1
    fi

    echo "Creating virtual environment..."
    python3 -m venv .chroma-venv

    echo "Installing Python dependencies (this may take a minute)..."
    ./.chroma-venv/bin/pip install -r requirements.txt --quiet

    echo "Python environment ready!"
    echo ""
fi

echo "Starting AI Chat WebApp..."
echo "Open http://localhost:3000 in your browser"
echo "Press Ctrl+C to stop"
echo ""

./node/bin/node server.js
EOF
  chmod +x "$DIST_FOLDER/run.sh"

  # macOS .command file for double-click from Finder
  cat > "$DIST_FOLDER/Run.command" << 'EOF'
#!/bin/bash
# Double-click launcher for AI Chat WebApp
APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

# Setup Python environment if needed
if [ ! -d ".chroma-venv" ]; then
    osascript -e 'display notification "Setting up Python environment..." with title "AI Chat WebApp"'
    if ! command -v python3 &> /dev/null; then
        osascript -e 'display alert "Python Required" message "python3 was not found. Please install Xcode Command Line Tools with: xcode-select --install"'
        exit 1
    fi
    python3 -m venv .chroma-venv
    ./.chroma-venv/bin/pip install -r requirements.txt --quiet
    osascript -e 'display notification "Setup complete! Starting app..." with title "AI Chat WebApp"'
fi

# Open browser after a short delay
(sleep 2 && open "http://localhost:3000") &

# Run the app
exec ./node/bin/node server.js
EOF
  chmod +x "$DIST_FOLDER/Run.command"

  # Create distribution README
  cat > "$DIST_FOLDER/PACKAGE-README.txt" << EOF
AI Chat WebApp — macOS Standalone Package
=========================================

This folder contains a self-contained version of the app.
No Node.js or Python installation is required.

Quick Start
-----------
1. Copy this folder anywhere you like.
2. Double-click "Run.command" (or run ./run.sh in Terminal).
   On first run, it will set up a Python virtual environment
   (macOS already includes python3). This takes a few minutes
   because it installs PyTorch and the BGE reranker dependencies.
3. Your browser will open automatically to http://localhost:3000

First-run setup
---------------
The app needs a local Python environment for Chroma DB features.
This is created automatically on first launch using the system
python3 that comes with macOS. The environment downloads the
BGE reranker model from Hugging Face on first query.

API Keys
--------
Edit the .env file in this folder to add your API keys:
  - DEEPSEEK_API_KEY
  - KIMI_API_KEY
  - QWEN_API_KEY

You can copy env.example to .env if .env doesn't exist yet.

Notes
-----
- The app runs a local server on port 3000.
- The .chroma-venv folder is created on first run and reused afterward.
- To completely reset: delete .chroma-venv and .env, then run again.

Built for: $ARCH macOS
EOF

  # Zip it up
  cd dist
  zip -rq "$ZIP_NAME" "$BINARY_NAME"
  cd ..

  echo ""
  echo "Done: dist/$ZIP_NAME"
}

# Build requested architectures
if [ "$BUILD_ARM64" = true ]; then
  build_for_arch "arm64"
fi

if [ "$BUILD_INTEL" = true ]; then
  build_for_arch "x64"
fi

echo ""
echo "========================================"
echo "Build complete!"
echo "========================================"
echo ""

if [ "$BUILD_ARM64" = true ]; then
  echo "Apple Silicon: dist/chat-webapp-mac-arm64.zip"
fi
if [ "$BUILD_INTEL" = true ]; then
  echo "Intel Mac:     dist/chat-webapp-mac-x64.zip"
fi

if [ "$BUILD_BOTH" = true ]; then
  echo ""
  echo "Send the appropriate zip to your friend based on their Mac:"
  echo "  - Apple Silicon (M1/M2/M3/M4): chat-webapp-mac-arm64.zip"
  echo "  - Intel Mac:                    chat-webapp-mac-x64.zip"
fi

echo ""
echo "Recipient instructions: unzip and double-click Run.command"
echo ""
