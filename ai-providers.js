const OpenAI = require('openai');
const { performance } = require('perf_hooks');

function formatDuration(ms) {
  if (ms < 1000) {
    return `${ms.toFixed(1)}ms`;
  }
  return `${(ms / 1000).toFixed(2)}s`;
}

class AIProvider {
  constructor() {
    this.providers = {
      deepseek: this.deepseekProvider.bind(this),
      kimi: this.kimiProvider.bind(this),
      qwen: this.qwenProvider.bind(this)
    };
    this.streamProviders = {
      deepseek: this.deepseekProviderStream.bind(this),
      kimi: this.kimiProviderStream.bind(this),
      qwen: this.qwenProviderStream.bind(this)
    };
  }

  async deepseekProvider(message, systemPrompt) {
    // Check if API key is set
    if (!process.env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY === 'test_key_placeholder') {
      return `[DeepSeek] Demo response to: "${message}"\n\nTo use DeepSeek with real API calls:\n1. Get an API key from https://platform.deepseek.com/\n2. Add it to your .env file as DEEPSEEK_API_KEY=your_actual_key`;
    }

    // DeepSeek uses OpenAI-compatible API
    const openai = new OpenAI({
      baseURL: 'https://api.deepseek.com',
      apiKey: process.env.DEEPSEEK_API_KEY
    });

    try {
      const completion = await openai.chat.completions.create({
        model: 'deepseek-v4-flash',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ],
        stream: false
      });

      return completion.choices[0].message.content;
    } catch (error) {
      console.error('DeepSeek API error:', error.status, error.code, error.message);
      return `[DeepSeek API Error] ${error.message}\n\nPlease check your API key and internet connection.`;
    }
  }

  async *deepseekProviderStream(message, systemPrompt) {
    const providerId = 'deepseek';
    const callStart = performance.now();
    if (!process.env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY === 'test_key_placeholder') {
      console.log(`[AI][${providerId}] No API key configured, using demo response`);
      const text = `[DeepSeek] Demo response to: "${message}"\n\nTo use DeepSeek with real API calls:\n1. Get an API key from https://platform.deepseek.com/\n2. Add it to your .env file as DEEPSEEK_API_KEY=your_actual_key`;
      for (const word of text.split(/(\s+)/)) {
        yield word;
        await new Promise(r => setTimeout(r, 15));
      }
      console.log(`[AI][${providerId}] Demo stream finished in ${formatDuration(performance.now() - callStart)}`);
      return;
    }

    console.log(`[AI][${providerId}] Calling API...`);
    const openai = new OpenAI({
      baseURL: 'https://api.deepseek.com',
      apiKey: process.env.DEEPSEEK_API_KEY
    });

    try {
      const stream = await openai.chat.completions.create({
        model: 'deepseek-v4-flash',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ],
        stream: true
      });

      let chunkCount = 0;
      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content || '';
        if (content) {
          if (chunkCount === 0) {
            console.log(`[AI][${providerId}] First token received after ${formatDuration(performance.now() - callStart)}`);
          }
          chunkCount++;
          yield content;
        }
      }
      console.log(`[AI][${providerId}] Stream finished: ${chunkCount} chunks in ${formatDuration(performance.now() - callStart)}`);
    } catch (error) {
      console.error('DeepSeek API error:', error.status, error.code, error.message);
      yield `[DeepSeek API Error] ${error.message}\n\nPlease check your API key and internet connection.`;
    }
  }

  async kimiProvider(message, systemPrompt) {
    // Check if API key is set
    if (!process.env.KIMI_API_KEY || process.env.KIMI_API_KEY === 'test_key_placeholder') {
      return `[Kimi] Demo response to: "${message}"\n\nTo use Kimi with real API calls:\n1. Get an API key from https://platform.moonshot.cn/\n2. Add it to your .env file as KIMI_API_KEY=your_actual_key`;
    }

    // Kimi uses OpenAI-compatible API
    const openai = new OpenAI({
      baseURL: 'https://api.moonshot.cn/v1',
      apiKey: process.env.KIMI_API_KEY
    });

    try {
      const completion = await openai.chat.completions.create({
        model: 'moonshot-v1-8k',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ],
        stream: false
      });

      return completion.choices[0].message.content;
    } catch (error) {
      console.error('Kimi API error:', error);
      return `[Kimi API Error] ${error.message}\n\nPlease check your API key and internet connection.`;
    }
  }

  async *kimiProviderStream(message, systemPrompt) {
    const providerId = 'kimi';
    const callStart = performance.now();
    if (!process.env.KIMI_API_KEY || process.env.KIMI_API_KEY === 'test_key_placeholder') {
      console.log(`[AI][${providerId}] No API key configured, using demo response`);
      const text = `[Kimi] Demo response to: "${message}"\n\nTo use Kimi with real API calls:\n1. Get an API key from https://platform.moonshot.cn/\n2. Add it to your .env file as KIMI_API_KEY=your_actual_key`;
      for (const word of text.split(/(\s+)/)) {
        yield word;
        await new Promise(r => setTimeout(r, 15));
      }
      console.log(`[AI][${providerId}] Demo stream finished in ${formatDuration(performance.now() - callStart)}`);
      return;
    }

    console.log(`[AI][${providerId}] Calling API...`);
    const openai = new OpenAI({
      baseURL: 'https://api.moonshot.cn/v1',
      apiKey: process.env.KIMI_API_KEY
    });

    try {
      const stream = await openai.chat.completions.create({
        model: 'moonshot-v1-8k',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ],
        stream: true
      });

      let chunkCount = 0;
      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content || '';
        if (content) {
          if (chunkCount === 0) {
            console.log(`[AI][${providerId}] First token received after ${formatDuration(performance.now() - callStart)}`);
          }
          chunkCount++;
          yield content;
        }
      }
      console.log(`[AI][${providerId}] Stream finished: ${chunkCount} chunks in ${formatDuration(performance.now() - callStart)}`);
    } catch (error) {
      console.error('Kimi API error:', error);
      yield `[Kimi API Error] ${error.message}\n\nPlease check your API key and internet connection.`;
    }
  }

  async qwenProvider(message, systemPrompt) {
    // Check if API key is set
    if (!process.env.QWEN_API_KEY || process.env.QWEN_API_KEY === 'test_key_placeholder') {
      return `[Qwen] Demo response to: "${message}"\n\nTo use Qwen with real API calls:\n1. Get an API key from https://dashscope.aliyun.com/\n2. Add it to your .env file as QWEN_API_KEY=your_actual_key`;
    }

    // Qwen uses OpenAI-compatible API
    const openai = new OpenAI({
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      apiKey: process.env.QWEN_API_KEY
    });

    try {
      const completion = await openai.chat.completions.create({
        model: 'qwen-turbo',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ],
        stream: false
      });

      return completion.choices[0].message.content;
    } catch (error) {
      console.error('Qwen API error:', error);
      return `[Qwen API Error] ${error.message}\n\nPlease check your API key and internet connection.`;
    }
  }

  async *qwenProviderStream(message, systemPrompt) {
    const providerId = 'qwen';
    const callStart = performance.now();
    if (!process.env.QWEN_API_KEY || process.env.QWEN_API_KEY === 'test_key_placeholder') {
      console.log(`[AI][${providerId}] No API key configured, using demo response`);
      const text = `[Qwen] Demo response to: "${message}"\n\nTo use Qwen with real API calls:\n1. Get an API key from https://dashscope.aliyun.com/\n2. Add it to your .env file as QWEN_API_KEY=your_actual_key`;
      for (const word of text.split(/(\s+)/)) {
        yield word;
        await new Promise(r => setTimeout(r, 15));
      }
      console.log(`[AI][${providerId}] Demo stream finished in ${formatDuration(performance.now() - callStart)}`);
      return;
    }

    console.log(`[AI][${providerId}] Calling API...`);
    const openai = new OpenAI({
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      apiKey: process.env.QWEN_API_KEY
    });

    try {
      const stream = await openai.chat.completions.create({
        model: 'qwen-turbo',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message }
        ],
        stream: true
      });

      let chunkCount = 0;
      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content || '';
        if (content) {
          if (chunkCount === 0) {
            console.log(`[AI][${providerId}] First token received after ${formatDuration(performance.now() - callStart)}`);
          }
          chunkCount++;
          yield content;
        }
      }
      console.log(`[AI][${providerId}] Stream finished: ${chunkCount} chunks in ${formatDuration(performance.now() - callStart)}`);
    } catch (error) {
      console.error('Qwen API error:', error);
      yield `[Qwen API Error] ${error.message}\n\nPlease check your API key and internet connection.`;
    }
  }

  async getResponse(message, providerId, systemPrompt = 'You are a helpful assistant.') {
    const provider = this.providers[providerId];
    
    if (!provider) {
      throw new Error(`Unknown provider: ${providerId}`);
    }

    return await provider(message, systemPrompt);
  }

  async *getResponseStream(message, providerId, systemPrompt = 'You are a helpful assistant.') {
    const provider = this.streamProviders[providerId];

    if (!provider) {
      throw new Error(`Unknown provider: ${providerId}`);
    }

    const start = performance.now();
    console.log(`[AI] getResponseStream started for provider "${providerId}"`);
    let chunkCount = 0;
    for await (const chunk of provider(message, systemPrompt)) {
      if (chunkCount === 0) {
        console.log(`[AI] First chunk yielded after ${formatDuration(performance.now() - start)}`);
      }
      chunkCount++;
      yield chunk;
    }
    console.log(`[AI] getResponseStream finished: ${chunkCount} chunks in ${formatDuration(performance.now() - start)}`);
  }
}

// Create singleton instance
const aiProvider = new AIProvider();

// Export function to get AI response
async function getAIResponse(message, providerId = 'deepseek', systemPrompt) {
  return await aiProvider.getResponse(message, providerId, systemPrompt);
}

// Export function to stream AI response
async function* getAIResponseStream(message, providerId = 'deepseek', systemPrompt) {
  yield* aiProvider.getResponseStream(message, providerId, systemPrompt);
}

module.exports = { getAIResponse, getAIResponseStream, AIProvider };
