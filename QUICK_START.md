# Quick Start Guide

## 🚀 Get Started in 3 Steps

### 1. Install Dependencies
```bash
npm install
```

### 2. Start the Server
```bash
npm start
```

Or use the provided scripts:
- **Mac/Linux**: `./start.sh`
- **Windows**: `start.bat`

### 3. Open Your Browser
Navigate to: http://localhost:3000

## 📁 Project Structure

```
├── server.js              # Main Express server
├── ai-providers.js       # AI provider implementations
├── package.json          # Dependencies
├── env.example          # Environment template
├── public/              # Frontend files
│   ├── index.html       # Chat interface
│   ├── styles.css       # Styling
│   └── script.js        # Frontend logic
├── start.sh             # Startup script (Mac/Linux)
├── start.bat            # Startup script (Windows)
├── README.md            # Full documentation
└── QUICK_START.md       # This file
```

## 🎯 Default Configuration

The app comes pre-configured with:
- **Default Provider**: DeepSeek
- **Demo Mode**: Works without API keys (shows instructions)
- **Port**: 3000

## 🔧 Adding Real API Keys

1. Copy the environment template:
   ```bash
   cp env.example .env
   ```

2. Edit `.env` and add your API keys:
   - Get DeepSeek key: https://platform.deepseek.com/
   - Get OpenAI key: https://platform.openai.com/
   - Get Anthropic key: https://console.anthropic.com/

3. Restart the server

## 🎨 Features

✅ **Multiple AI Providers**: DeepSeek, OpenAI, Claude, Ollama  
✅ **Clean Modern UI**: Responsive design with animations  
✅ **Real-time Chat**: Interactive conversation interface  
✅ **Copy Messages**: Click any message to copy  
✅ **Provider Switching**: Easy toggle between AI providers  
✅ **Demo Mode**: Works immediately without API keys  
✅ **Error Handling**: Graceful error messages and recovery  

## 🚨 Troubleshooting

**Server won't start?**
- Check if port 3000 is available
- Verify Node.js is installed: `node --version`
- Check npm: `npm --version`

**API keys not working?**
- Ensure keys are correctly added to `.env`
- Check API provider status pages
- Verify internet connection

**Need help?**
- Check the full README.md for detailed instructions
- Review error messages in the terminal
- Test with demo mode first

## 📱 Access from Other Devices

If you want to access from other devices on your network:
1. Find your local IP address
2. Use: `http://[YOUR_IP]:3000`
3. Make sure firewall allows port 3000

---

**Enjoy chatting with AI!** 🤖💬