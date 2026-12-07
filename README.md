# Madacan Client

A client application for Madacan HR services with comprehensive employee interaction management.

## Features

- REST API server
- Health check endpoints
- Employee reporting system for HR issues
- HR ticket management system
- Configurable environment variables
- Modular structure for easy extension

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the server:
   ```bash
   npm start
   ```

3. For development with auto-reload:
   ```bash
   npm run dev
   ```

## API Endpoints

### Health & Status
- `GET /health` - Health check
- `GET /api/status` - Service status

### Employee Reporting Endpoints

**Leave & Permission Requests**
- `POST /api/leave-request` - Submit leave/permission request
  ```json
  {
    "employeeName": "John Doe",
    "employeeId": "EMP001",
    "leaveType": "annual",
    "startDate": "2024-01-15",
    "endDate": "2024-01-20",
    "reason": "Family vacation"
  }
  ```

**Contract End Notifications**
- `POST /api/contract-end` - Notify about contract end
  ```json
  {
    "employeeName": "Jane Smith",
    "employeeId": "EMP002",
    "contractEndDate": "2024-03-31",
    "reason": "Contract completion",
    "notes": "Performance review completed"
  }
  ```

**Demerit Points Reports**
- `POST /api/demerit-points` - Report demerit points
  ```json
  {
    "employeeName": "Bob Johnson",
    "employeeId": "EMP003",
    "points": 5,
    "violationType": "tardiness",
    "description": "Arrived late 3 times in a week",
    "reportedBy": "manager"
  }
  ```

**Absence Reports**
- `POST /api/absence` - Report absence
  ```json
  {
    "employeeName": "Alice Brown",
    "employeeId": "EMP004",
    "absenceType": "sick",
    "startDate": "2024-01-10",
    "endDate": "2024-01-12",
    "reason": "Medical leave",
    "isExcused": true
  }
  ```

**Behavior Reports**
- `POST /api/behavior-report` - Report behavioral issues
  ```json
  {
    "employeeName": "Charlie Wilson",
    "employeeId": "EMP005",
    "behaviorType": "late",
    "description": "Consistently late for morning shifts",
    "severity": "medium",
    "reportedBy": "supervisor"
  }
  ```

### HR Management Endpoints

**Ticket Management**
- `GET /api/hr/tickets` - Get all open tickets
- `GET /api/hr/tickets/all` - Get all tickets (including closed)
- `GET /api/hr/tickets/:id` - Get specific ticket by ID
- `PUT /api/hr/tickets/:id` - Update ticket status and action
- `PATCH /api/hr/tickets/:id/close` - Close a ticket
- `DELETE /api/hr/tickets/:id` - Delete a ticket
- `GET /api/hr/tickets/stats` - Get ticket statistics

**HR Action Example**
```json
{
  "status": "in_progress",
  "actionTaken": "Scheduled meeting with employee",
  "notes": "Discussion about performance improvement plan"
}
```

## Environment Variables

Create a `.env` file in the root directory:

```
PORT=3000
```

## Ticket Flow

1. **Employee submits report** → Creates open ticket
2. **HR views tickets** → Can see all open issues
3. **HR takes action** → Updates ticket status and notes
4. **HR resolves issue** → Closes ticket

## Data Structure

Each ticket contains:
- `id`: Unique identifier
- `type`: Ticket type (leave_permission, contract_end, demerit_points, absence, behavior_report)
- `employeeName`: Employee name
- `employeeId`: Employee ID
- `status`: open, in_progress, closed
- `createdAt`: Creation timestamp
- `updatedAt`: Last update timestamp
- Type-specific fields based on ticket type

## License

MIT