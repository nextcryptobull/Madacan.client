// Test script to verify deployment
async function testDeployment() {
  const baseUrl = process.env.BASE_URL || 'https://madacan-client.vercel.app';
  console.log('Testing deployment at ' + baseUrl);
  try {
    const health = await fetch(baseUrl + '/health');
    const healthData = await health.json();
    console.log('Health check:', healthData);
    const status = await fetch(baseUrl + '/api/status');
    const statusData = await status.json();
    console.log('Status check:', statusData);
    console.log('Deployment test passed!');
  } catch (error) {
    console.error('Deployment test failed:', error.message);
  }
}

testDeployment();
