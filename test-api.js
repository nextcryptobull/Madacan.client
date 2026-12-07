const axios = require('axios');

const BASE_URL = 'http://localhost:3000';

async function testAPI() {
  console.log('Testing Madacan HR API...\n');

  try {
    // Test health check
    console.log('1. Testing health check...');
    const health = await axios.get(`${BASE_URL}/health`);
    console.log('✓ Health check passed:', health.data);

    // Test employee reporting
    console.log('\n2. Testing employee reporting...');
    
    // Submit leave request
    const leaveRequest = {
      employeeName: 'John Doe',
      employeeId: 'EMP001',
      leaveType: 'annual',
      startDate: '2024-01-15',
      endDate: '2024-01-20',
      reason: 'Family vacation'
    };
    const leaveResponse = await axios.post(`${BASE_URL}/api/leave-request`, leaveRequest);
    console.log('✓ Leave request created:', leaveResponse.data.id);

    // Submit demerit points
    const demeritRequest = {
      employeeName: 'Bob Johnson',
      employeeId: 'EMP003',
      points: 5,
      violationType: 'tardiness',
      description: 'Arrived late 3 times in a week',
      reportedBy: 'manager'
    };
    const demeritResponse = await axios.post(`${BASE_URL}/api/demerit-points`, demeritRequest);
    console.log('✓ Demerit points report created:', demeritResponse.data.id);

    // Submit behavior report
    const behaviorRequest = {
      employeeName: 'Charlie Wilson',
      employeeId: 'EMP005',
      behaviorType: 'late',
      description: 'Consistently late for morning shifts',
      severity: 'medium',
      reportedBy: 'supervisor'
    };
    const behaviorResponse = await axios.post(`${BASE_URL}/api/behavior-report`, behaviorRequest);
    console.log('✓ Behavior report created:', behaviorResponse.data.id);

    // Test HR management
    console.log('\n3. Testing HR management...');
    
    // Get all open tickets
    const openTickets = await axios.get(`${BASE_URL}/api/hr/tickets`);
    console.log('✓ Open tickets:', openTickets.data.length);

    // Get ticket stats
    const stats = await axios.get(`${BASE_URL}/api/hr/tickets/stats`);
    console.log('✓ Ticket statistics:', stats.data);

    // Update a ticket
    const ticketId = openTickets.data[0].id;
    const updateResponse = await axios.put(`${BASE_URL}/api/hr/tickets/${ticketId}`, {
      status: 'in_progress',
      actionTaken: 'Scheduled meeting with employee',
      notes: 'Discussion about performance improvement plan'
    });
    console.log('✓ Ticket updated:', updateResponse.data.status);

    // Close a ticket
    const closeResponse = await axios.patch(`${BASE_URL}/api/hr/tickets/${ticketId}/close`);
    console.log('✓ Ticket closed:', closeResponse.data.status);

    console.log('\n✅ All tests completed successfully!');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    if (error.response) {
      console.error('Error response:', error.response.data);
    }
  }
}

// Run tests
testAPI();