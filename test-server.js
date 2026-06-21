// Simple test to verify the server works
const http = require('http');

const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/api/providers',
  method: 'GET',
  headers: {
    'Content-Type': 'application/json'
  }
};

const req = http.request(options, (res) => {
  console.log(`Status Code: ${res.statusCode}`);
  
  let data = '';
  res.on('data', (chunk) => {
    data += chunk;
  });
  
  res.on('end', () => {
    try {
      const providers = JSON.parse(data);
      console.log('Available providers:', providers.map(p => p.name).join(', '));
      console.log('✅ Server is working correctly!');
    } catch (error) {
      console.error('❌ Failed to parse response:', error.message);
    }
  });
});

req.on('error', (error) => {
  console.error('❌ Server test failed:', error.message);
  console.log('Make sure the server is running with: npm start');
});

req.end();