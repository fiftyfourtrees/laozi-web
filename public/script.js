class ChatApp {
    constructor() {
        this.currentProvider = 'deepseek';
        this.messages = [];
        this.isLoading = false;
        this.systemPromptHistory = [];
        this.currentSystemPrompt = null;
        this.chatActive = false;
        this.abortController = null;
        
        // Chroma state
        this.chromaCollections = [];
        this.isUploading = false;
        
        this.initializeElements();
        this.bindEvents();
        this.loadProviders();
        this.loadInitialMessage();
        this.checkChromaStatus();
    }

    initializeElements() {
        this.providersList = document.getElementById('providersList');
        this.currentProviderEl = document.getElementById('currentProvider');
        this.chatMessages = document.getElementById('chatMessages');
        this.messageInput = document.getElementById('messageInput');
        this.sendButton = document.getElementById('sendButton');
        this.status = document.getElementById('status');
        this.systemPromptInput = document.getElementById('systemPromptInput');
        this.applySystemPromptBtn = document.getElementById('applySystemPromptBtn');
        this.newChatButton = document.getElementById('newChatButton');
        this.promptHistoryList = document.getElementById('promptHistoryList');
        this.saveHistoryBtn = document.getElementById('saveHistoryBtn');
        this.inputOverlay = document.getElementById('inputOverlay');
        this.chatInputArea = document.getElementById('chatInputArea');
        
        // Chroma elements
        this.chromaDropZone = document.getElementById('chromaDropZone');
        this.dropZoneContent = document.getElementById('dropZoneContent');
        this.chromaFileInput = document.getElementById('chromaFileInput');
        this.chromaStatus = document.getElementById('chromaStatus');
        this.collectionSelect = document.getElementById('collectionSelect');
        this.connectCollectionBtn = document.getElementById('connectCollectionBtn');
        this.disconnectCollectionBtn = document.getElementById('disconnectCollectionBtn');
        this.chromaInfo = document.getElementById('chromaInfo');
        this.chromaError = document.getElementById('chromaError');
    }

    bindEvents() {
        this.sendButton.addEventListener('click', () => this.sendMessage());
        this.messageInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }
        });

        // Allow Shift+Enter for new line
        this.messageInput.addEventListener('keyup', (e) => {
            if (e.key === 'Enter' && e.shiftKey) {
                // Insert new line at cursor position
                const cursorPos = this.messageInput.selectionStart;
                const text = this.messageInput.value;
                this.messageInput.value = text.substring(0, cursorPos) + '\n' + text.substring(cursorPos);
                this.messageInput.selectionStart = this.messageInput.selectionEnd = cursorPos + 1;
            }
        });

        this.applySystemPromptBtn.addEventListener('click', () => this.applySystemPrompt());
        this.newChatButton.addEventListener('click', () => this.startNewChat());
        this.saveHistoryBtn.addEventListener('click', () => this.saveHistoryToFile());
        
        // Chroma events
        this.chromaDropZone.addEventListener('dragover', (e) => this.handleDragOver(e));
        this.chromaDropZone.addEventListener('dragleave', (e) => this.handleDragLeave(e));
        this.chromaDropZone.addEventListener('drop', (e) => this.handleDrop(e));
        this.chromaDropZone.addEventListener('click', () => this.chromaFileInput.click());
        this.chromaFileInput.addEventListener('change', (e) => this.handleFileSelect(e));
        this.connectCollectionBtn.addEventListener('click', () => this.connectCollection());
        this.disconnectCollectionBtn.addEventListener('click', () => this.disconnectCollection());
    }

    async loadProviders() {
        try {
            const response = await fetch('/api/providers');
            const providers = await response.json();
            this.renderProviders(providers);
        } catch (error) {
            console.error('Failed to load providers:', error);
            this.showError('Failed to load AI providers');
        }
    }

    renderProviders(providers) {
        this.providersList.innerHTML = '';
        
        providers.forEach(provider => {
            const providerCard = document.createElement('div');
            providerCard.className = `provider-card ${provider.id === this.currentProvider ? 'active' : ''}`;
            providerCard.innerHTML = `
                <div class="provider-icon">
                    <i class="fas fa-${this.getProviderIcon(provider.id)}"></i>
                </div>
                <div class="provider-info">
                    <h4>${provider.name}</h4>
                    <p>${provider.description}</p>
                </div>
            `;
            
            providerCard.addEventListener('click', () => this.switchProvider(provider));
            this.providersList.appendChild(providerCard);
        });
    }

    getProviderIcon(providerId) {
        const icons = {
            deepseek: 'brain',
            kimi: 'moon',
            qwen: 'star'
        };
        return icons[providerId] || 'robot';
    }

    switchProvider(provider) {
        this.currentProvider = provider.id;
        
        // Update current provider display
        this.currentProviderEl.innerHTML = `
            <div class="provider-icon">
                <i class="fas fa-${this.getProviderIcon(provider.id)}"></i>
            </div>
            <div class="provider-info">
                <h4>${provider.name}</h4>
                <p>${provider.description}</p>
            </div>
        `;

        // Update active state in providers list
        document.querySelectorAll('.provider-card').forEach(card => {
            card.classList.remove('active');
        });
        document.querySelectorAll('.provider-card').forEach(card => {
            if (card.querySelector('h4').textContent === provider.name) {
                card.classList.add('active');
            }
        });

        // Add system message about provider switch
        this.addMessage({
            type: 'system',
            content: `Switched to ${provider.name}. You can now chat with this AI provider.`,
            timestamp: new Date()
        });
    }

    loadInitialMessage() {
        this.addMessage({
            type: 'system',
            content: 'Welcome to AI Chat WebApp! Select an AI provider from the sidebar, enter a system prompt, and click "Apply & Start New Chat" to begin.',
            timestamp: new Date()
        });
    }

    applySystemPrompt() {
        const prompt = this.systemPromptInput.value.trim();
        if (!prompt) {
            this.showNotification('Please enter a system prompt first!', 'warning');
            return;
        }

        // Add to history
        const historyEntry = {
            prompt: prompt,
            timestamp: new Date(),
            provider: this.currentProvider
        };
        this.systemPromptHistory.push(historyEntry);
        this.currentSystemPrompt = prompt;

        // Render history
        this.renderHistory();

        // Enable chat
        this.chatActive = true;
        this.enableChatInput();

        // Start new chat with applied prompt
        this.messages = [];
        this.chatMessages.innerHTML = '';
        
        this.addMessage({
            type: 'system',
            content: `New chat started with system prompt applied. Provider: ${this.getProviderName(this.currentProvider)}`,
            timestamp: new Date()
        });

        this.showNotification('System prompt applied. You can now start chatting!', 'success');
    }

    enableChatInput() {
        this.messageInput.disabled = false;
        this.sendButton.disabled = false;
        this.inputOverlay.classList.add('hidden');
        this.chatInputArea.classList.add('active');
    }

    disableChatInput() {
        this.messageInput.disabled = true;
        this.sendButton.disabled = true;
        this.inputOverlay.classList.remove('hidden');
        this.chatInputArea.classList.remove('active');
    }

    startNewChat() {
        // Clear messages
        this.messages = [];
        this.chatMessages.innerHTML = '';
        
        if (this.chatActive && this.currentSystemPrompt) {
            this.addMessage({
                type: 'system',
                content: 'New chat started with the current system prompt. You can continue chatting.',
                timestamp: new Date()
            });
        } else {
            this.chatActive = false;
            this.currentSystemPrompt = null;
            this.disableChatInput();
            this.addMessage({
                type: 'system',
                content: 'New chat started. Enter a system prompt and click "Apply & Start New Chat" to begin.',
                timestamp: new Date()
            });
        }
    }

    getSystemPrompt() {
        return this.currentSystemPrompt || this.systemPromptInput.value.trim() || 'You are a helpful assistant.';
    }

    renderHistory() {
        if (this.systemPromptHistory.length === 0) {
            this.promptHistoryList.innerHTML = '<div class="history-empty">No prompts applied yet</div>';
            return;
        }

        this.promptHistoryList.innerHTML = '';
        
        // Show most recent first
        [...this.systemPromptHistory].reverse().forEach((entry, index) => {
            const historyEl = document.createElement('div');
            historyEl.className = 'history-item';
            
            const timestamp = entry.timestamp.toLocaleTimeString([], { 
                hour: '2-digit', 
                minute: '2-digit' 
            });
            
            const isCurrent = entry === this.systemPromptHistory[this.systemPromptHistory.length - 1];
            
            historyEl.innerHTML = `
                <div class="history-item-header">
                    <span class="history-number">#${this.systemPromptHistory.length - index}</span>
                    <span class="history-time">${timestamp}</span>
                    ${isCurrent ? '<span class="history-current">current</span>' : '<span class="history-restore-hint"><i class="fas fa-reply"></i> Click to restore</span>'}
                </div>
                <div class="history-prompt">${this.escapeHtml(entry.prompt)}</div>
                <div class="history-provider">
                    <i class="fas fa-${this.getProviderIcon(entry.provider)}"></i>
                    ${this.getProviderName(entry.provider)}
                </div>
            `;
            
            historyEl.addEventListener('click', () => this.restorePrompt(entry.prompt));
            this.promptHistoryList.appendChild(historyEl);
        });
    }

    saveHistoryToFile() {
        if (this.systemPromptHistory.length === 0) {
            this.showNotification('No prompt history to save!', 'warning');
            return;
        }

        let content = 'System Prompt History\n';
        content += '======================\n\n';
        content += `Session Date: ${new Date().toLocaleString()}\n`;
        content += `Total Prompts: ${this.systemPromptHistory.length}\n\n`;
        content += '======================\n\n';

        this.systemPromptHistory.forEach((entry, index) => {
            const timestamp = entry.timestamp.toLocaleString();
            content += `--- Entry #${index + 1} ---\n`;
            content += `Time: ${timestamp}\n`;
            content += `Provider: ${this.getProviderName(entry.provider)}\n`;
            content += `Prompt:\n${entry.prompt}\n`;
            content += '\n======================\n\n';
        });

        const blob = new Blob([content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `system-prompt-history-${new Date().toISOString().slice(0, 10)}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        this.showNotification('History saved to file!', 'success');
    }

    async sendMessage() {
        if (this.isLoading) {
            this.stopResponse();
            return;
        }

        const message = this.messageInput.value.trim();
        if (!message) return;
        if (!this.chatActive) {
            this.showNotification('Please apply a system prompt first!', 'warning');
            return;
        }

        const clientStart = performance.now();
        console.log('[chat client] Sending message...');

        // Add user message
        this.addMessage({
            type: 'user',
            content: message,
            timestamp: new Date()
        });

        // Clear input
        this.messageInput.value = '';
        
        // Set loading state and show Stop button
        this.isLoading = true;
        this.sendButton.disabled = false;
        this.sendButton.innerHTML = '<i class="fas fa-stop"></i> Stop';
        this.sendButton.classList.add('stop-btn');

        // Create empty assistant message for streaming
        const assistantMessage = {
            type: 'assistant',
            content: '',
            timestamp: new Date(),
            provider: this.currentProvider
        };
        this.messages.push(assistantMessage);
        const messageEl = this.createAssistantMessageElement(assistantMessage);

        try {
            this.abortController = new AbortController();
            const response = await fetch('/api/chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    message: message,
                    provider: this.currentProvider,
                    systemPrompt: this.getSystemPrompt()
                }),
                signal: this.abortController.signal
            });

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            const ttfb = performance.now() - clientStart;
            console.log(`[chat client] TTFB (time to first byte): ${ttfb.toFixed(1)}ms`);

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) {
                    // Flush any remaining bytes from decoder
                    buffer += decoder.decode();
                    break;
                }
                
                buffer += decoder.decode(value, { stream: true });
                
                // Parse SSE events
                const lines = buffer.split('\n');
                buffer = lines.pop() || ''; // Keep incomplete line in buffer
                
                for (let i = 0; i < lines.length; i++) {
                    let line = lines[i];
                    // Trim carriage returns (some proxies/send \r\n)
                    line = line.replace(/\r$/, '');
                    
                    if (line.startsWith('data: ')) {
                        const data = line.slice(6);
                        if (!data.trim()) continue;
                        
                        let parsed;
                        try {
                            parsed = JSON.parse(data);
                        } catch (e) {
                            console.error('SSE parse error:', e.message, 'raw data:', JSON.stringify(data));
                            continue; // Skip malformed lines, don't crash
                        }
                        
                        if (parsed.chunk !== undefined) {
                            assistantMessage.content += parsed.chunk;
                            const p = messageEl.querySelector('.message-content p');
                            if (p) p.textContent = assistantMessage.content;
                            this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
                        } else if (parsed.done) {
                            // Stream complete
                        } else if (parsed.error) {
                            throw new Error(parsed.error);
                        }
                    }
                }
            }
            
            const clientTotal = performance.now() - clientStart;
            console.log(`[chat client] Stream reading finished in ${clientTotal.toFixed(1)}ms`);

            // Process any leftover buffer after stream ends
            if (buffer.trim()) {
                let line = buffer.replace(/\r$/, '');
                if (line.startsWith('data: ')) {
                    const data = line.slice(6);
                    if (data.trim()) {
                        try {
                            const parsed = JSON.parse(data);
                            if (parsed.chunk !== undefined) {
                                assistantMessage.content += parsed.chunk;
                                const p = messageEl.querySelector('.message-content p');
                                if (p) p.textContent = assistantMessage.content;
                            } else if (parsed.error) {
                                throw new Error(parsed.error);
                            }
                        } catch (e) {
                            console.error('SSE final buffer parse error:', e.message, 'raw data:', JSON.stringify(data));
                        }
                    }
                }
            }

        } catch (error) {
            const clientTotal = performance.now() - clientStart;
            console.log(`[chat client] Request ended after ${clientTotal.toFixed(1)}ms`);
            if (error.name === 'AbortError') {
                assistantMessage.content += '\n\n[Stopped by user]';
                const p = messageEl.querySelector('.message-content p');
                if (p) p.textContent = assistantMessage.content;
            } else {
                console.error('Chat error:', error);
                assistantMessage.content = `Error: ${error.message}. Please check your API keys and try again.`;
                messageEl.classList.remove('assistant');
                messageEl.classList.add('system');
                const p = messageEl.querySelector('.message-content p');
                if (p) p.textContent = assistantMessage.content;
            }
        } finally {
            this.isLoading = false;
            this.sendButton.innerHTML = '<i class="fas fa-paper-plane"></i> Send';
            this.sendButton.classList.remove('stop-btn');
            this.abortController = null;
            
            // Add click to copy
            const contentEl = messageEl.querySelector('.message-content');
            if (contentEl) {
                contentEl.addEventListener('click', () => {
                    this.copyToClipboard(assistantMessage.content, 'Message copied to clipboard!');
                });
            }
        }
    }

    createAssistantMessageElement(message) {
        const messageEl = document.createElement('div');
        messageEl.className = `message ${message.type}`;
        
        const timestamp = message.timestamp.toLocaleTimeString([], { 
            hour: '2-digit', 
            minute: '2-digit' 
        });
        
        const providerName = this.getProviderName(message.provider);
        const providerInfo = `<span class="provider-name">${providerName}</span>`;

        messageEl.innerHTML = `
            <div class="message-content">
                <p></p>
                <div class="message-meta">
                    <span>${timestamp}</span>
                    ${providerInfo}
                </div>
            </div>
        `;

        this.chatMessages.appendChild(messageEl);
        this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
        return messageEl;
    }

    addMessage(message) {
        this.messages.push(message);
        this.renderMessage(message);
        
        // Scroll to bottom
        this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
    }

    renderMessage(message) {
        const messageEl = document.createElement('div');
        messageEl.className = `message ${message.type}`;
        
        const timestamp = message.timestamp.toLocaleTimeString([], { 
            hour: '2-digit', 
            minute: '2-digit' 
        });
        
        let providerInfo = '';
        if (message.type === 'assistant') {
            const providerName = this.getProviderName(message.provider);
            providerInfo = `<span class="provider-name">${providerName}</span>`;
        }

        messageEl.innerHTML = `
            <div class="message-content">
                <p>${this.escapeHtml(message.content)}</p>
                <div class="message-meta">
                    <span>${timestamp}</span>
                    ${providerInfo}
                </div>
            </div>
        `;

        // Add click to copy functionality
        messageEl.querySelector('.message-content').addEventListener('click', () => {
            this.copyToClipboard(message.content, 'Message copied to clipboard!');
        });

        this.chatMessages.appendChild(messageEl);
    }

    getProviderName(providerId) {
        const names = {
            deepseek: 'DeepSeek',
            kimi: 'Kimi',
            qwen: 'Qwen'
        };
        return names[providerId] || 'AI Assistant';
    }

    stopResponse() {
        if (this.abortController) {
            this.abortController.abort();
        }
    }

    showError(message) {
        this.addMessage({
            type: 'system',
            content: message,
            timestamp: new Date()
        });
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    async copyToClipboard(text, notificationText = 'Copied to clipboard!') {
        try {
            await navigator.clipboard.writeText(text);
            this.showNotification(notificationText, 'success');
        } catch (error) {
            console.error('Failed to copy:', error);
            // Fallback for older browsers
            const textArea = document.createElement('textarea');
            textArea.value = text;
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand('copy');
            document.body.removeChild(textArea);
            this.showNotification(notificationText, 'success');
        }
    }

    restorePrompt(prompt) {
        this.systemPromptInput.value = prompt;
        this.showNotification('System prompt restored from history. Click "Apply & Start New Chat" to use it.', 'success');
    }

    showNotification(message, type = 'success') {
        // Remove existing notification
        const existingNotification = document.querySelector('.copy-notification');
        if (existingNotification) {
            existingNotification.remove();
        }

        const notification = document.createElement('div');
        notification.className = `copy-notification ${type}`;
        notification.textContent = message;
        document.body.appendChild(notification);

        // Auto-remove after animation
        setTimeout(() => {
            if (notification.parentNode) {
                notification.remove();
            }
        }, 2300);
    }

    // ====================
    // Chroma DB Methods
    // ====================

    handleDragOver(e) {
        e.preventDefault();
        e.stopPropagation();
        this.chromaDropZone.classList.add('drag-over');
    }

    handleDragLeave(e) {
        e.preventDefault();
        e.stopPropagation();
        this.chromaDropZone.classList.remove('drag-over');
    }

    async handleDrop(e) {
        e.preventDefault();
        e.stopPropagation();
        this.chromaDropZone.classList.remove('drag-over');
        
        if (this.isUploading) return;

        const items = e.dataTransfer.items;
        const files = e.dataTransfer.files;

        if (!items || items.length === 0) {
            this.showChromaError('No files dropped.');
            return;
        }

        // Check if it's a zip file
        const isZip = files.length === 1 && files[0].name.toLowerCase().endsWith('.zip');

        if (isZip) {
            await this.uploadFiles([files[0]]);
        } else {
            // Handle folder drop
            const entry = items[0].webkitGetAsEntry();
            if (entry && entry.isDirectory) {
                const fileList = [];
                await this.readDirectory(entry, '', fileList);
                await this.uploadFiles(fileList);
            } else if (entry && entry.isFile) {
                // Single file dropped (not zip) - probably invalid
                this.showChromaError("This doesn't look like a Chroma DB. Expected a folder or .zip file.");
            } else {
                this.showChromaError('Unable to read dropped items.');
            }
        }
    }

    async handleFileSelect(e) {
        const files = Array.from(e.target.files);
        if (files.length === 0) return;
        await this.uploadFiles(files);
        e.target.value = '';
    }

    readDirectory(directoryEntry, path, fileList) {
        return new Promise((resolve) => {
            const dirReader = directoryEntry.createReader();
            const readEntries = () => {
                dirReader.readEntries(async (entries) => {
                    if (entries.length === 0) {
                        resolve();
                        return;
                    }
                    for (const entry of entries) {
                        if (entry.isFile) {
                            const file = await new Promise((res) => entry.file(res));
                            file.relativePath = path + entry.name;
                            fileList.push(file);
                        } else if (entry.isDirectory) {
                            await this.readDirectory(entry, path + entry.name + '/', fileList);
                        }
                    }
                    readEntries(); // Continue reading (Chrome returns batches)
                });
            };
            readEntries();
        });
    }

    async uploadFiles(files) {
        this.isUploading = true;
        this.hideChromaError();
        this.setDropZoneLoading(true);

        try {
            const formData = new FormData();
            files.forEach((file) => {
                const filename = file.relativePath || file.webkitRelativePath || file.name;
                formData.append('files', file, filename);
            });

            const response = await fetch('/api/chroma/upload', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            if (!response.ok) {
                this.showChromaError(data.error || 'Upload failed.');
                return;
            }

            this.chromaCollections = data.collections || [];
            this.showCollectionSelector();
            this.showNotification(`Found ${this.chromaCollections.length} collection(s)`, 'success');
        } catch (error) {
            console.error('Upload error:', error);
            this.showChromaError('Upload failed. Please try again.');
        } finally {
            this.isUploading = false;
            this.setDropZoneLoading(false);
        }
    }

    showCollectionSelector() {
        this.collectionSelect.innerHTML = '<option value="">-- Choose --</option>';
        this.chromaCollections.forEach((name) => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            this.collectionSelect.appendChild(option);
        });

        this.chromaDropZone.style.display = 'none';
        this.chromaStatus.style.display = 'block';
        this.collectionSelect.style.display = '';
        const label = this.chromaStatus.querySelector('.chroma-collections label');
        if (label) label.style.display = '';
        this.connectCollectionBtn.style.display = 'inline-flex';
        this.disconnectCollectionBtn.style.display = 'none';
        this.collectionSelect.disabled = false;
        this.chromaInfo.textContent = `${this.chromaCollections.length} collection(s) available`;
    }

    async connectCollection() {
        const collectionName = this.collectionSelect.value;
        if (!collectionName) {
            this.showNotification('Please select a collection first.', 'warning');
            return;
        }

        this.connectCollectionBtn.disabled = true;
        this.connectCollectionBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Connecting...';

        try {
            const response = await fetch('/api/chroma/connect', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ collectionName })
            });

            const data = await response.json();

            if (!response.ok) {
                this.showNotification(data.error || 'Connection failed.', 'error');
                return;
            }

            // Save to localStorage (collection name only, not path)
            localStorage.setItem('lastCollectionName', collectionName);

            this.connectCollectionBtn.style.display = 'none';
            this.disconnectCollectionBtn.style.display = 'inline-flex';
            this.collectionSelect.disabled = true;
            this.chromaInfo.innerHTML = `<span class="chroma-connected"><i class="fas fa-check-circle"></i> Connected to <strong>${this.escapeHtml(collectionName)}</strong> (${data.count} documents)</span>`;
            this.showNotification(`Connected to collection: ${collectionName}`, 'success');
        } catch (error) {
            console.error('Connect error:', error);
            this.showNotification('Connection failed.', 'error');
        } finally {
            this.connectCollectionBtn.disabled = false;
            this.connectCollectionBtn.innerHTML = '<i class="fas fa-plug"></i> Connect';
        }
    }

    async disconnectCollection() {
        try {
            await fetch('/api/chroma/disconnect', { method: 'POST' });
        } catch (error) {
            console.error('Disconnect error:', error);
        }

        localStorage.removeItem('lastCollectionName');
        this.chromaCollections = [];
        this.collectionSelect.innerHTML = '<option value="">-- Choose --</option>';
        this.collectionSelect.disabled = false;
        this.collectionSelect.style.display = '';
        const label = this.chromaStatus.querySelector('.chroma-collections label');
        if (label) label.style.display = '';
        this.chromaStatus.style.display = 'none';
        this.chromaDropZone.style.display = 'block';
        this.chromaInfo.textContent = '';
        this.hideChromaError();
        this.showNotification('Collection disconnected. Drop a new book to continue.', 'success');
    }

    async checkChromaStatus() {
        try {
            const response = await fetch('/api/chroma/status');
            const data = await response.json();

            const lastCollectionName = localStorage.getItem('lastCollectionName');

            if (data.active && data.collectionName) {
                // Already connected (e.g., from a previous session if server kept state)
                this.chromaDropZone.style.display = 'none';
                this.chromaStatus.style.display = 'block';
                this.connectCollectionBtn.style.display = 'none';
                this.disconnectCollectionBtn.style.display = 'inline-flex';
                this.collectionSelect.disabled = true;
                this.collectionSelect.style.display = '';
                const label = this.chromaStatus.querySelector('.chroma-collections label');
                if (label) label.style.display = '';
                this.collectionSelect.innerHTML = `<option value="${this.escapeHtml(data.collectionName)}">${this.escapeHtml(data.collectionName)}</option>`;
                this.chromaInfo.innerHTML = `<span class="chroma-connected"><i class="fas fa-check-circle"></i> Connected to <strong>${this.escapeHtml(data.collectionName)}</strong></span>`;
            } else if (lastCollectionName) {
                // Prompt user to re-drop
                this.chromaDropZone.style.display = 'none';
                this.chromaStatus.style.display = 'block';
                this.connectCollectionBtn.style.display = 'none';
                this.disconnectCollectionBtn.style.display = 'inline-flex';
                this.collectionSelect.style.display = 'none';
                const label = this.chromaStatus.querySelector('.chroma-collections label');
                if (label) label.style.display = 'none';
                this.chromaInfo.innerHTML = `<span class="chroma-reconnect-hint"><i class="fas fa-info-circle"></i> Re-drop your book to reconnect to <strong>${this.escapeHtml(lastCollectionName)}</strong></span>`;
            }
        } catch (error) {
            console.error('Status check error:', error);
        }
    }

    showChromaError(message) {
        this.chromaError.textContent = message;
        this.chromaError.style.display = 'block';
    }

    hideChromaError() {
        this.chromaError.style.display = 'none';
        this.chromaError.textContent = '';
    }

    setDropZoneLoading(isLoading) {
        if (isLoading) {
            this.dropZoneContent.innerHTML = `
                <i class="fas fa-spinner fa-spin"></i>
                <p>Uploading and validating...</p>
            `;
        } else {
            this.dropZoneContent.innerHTML = `
                <i class="fas fa-cloud-upload-alt"></i>
                <p>Drop a Chroma DB folder or .zip here</p>
                <span class="drop-zone-hint">or click to browse</span>
            `;
        }
    }
}

// Initialize the app when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new ChatApp();
});
