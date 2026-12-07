// Test script to verify deployment
const fetch = require('node-fetch');

async function testDeployment() {
  const baseUrl = 'https://madacan-client.vercel.app';
  
  try {
    console.log('Testing deployment...');
    
    // Test health endpoint
    const healthResponse = await fetch(`${baseUrl}/health`);
    const healthData = await healthResponse.json();
    console.log('Health check:', healthData);
    
    // Test status endpoint
    const statusResponse = await fetch(`${baseUrl}/api/status`);
    const statusData = await statusResponse.json();
    console.log('Status check:', statusData);
    
    console.log('✅ Deployment test passed!');
  } catch (error) {
    console.error('❌ Deployment test failed:', error.message);
  }
}

test-deployment();