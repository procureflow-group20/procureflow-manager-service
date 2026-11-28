# ProcureFlow Manager Service

The Manager Service is responsible for managing and reviewing procurement requests submitted by employees within their departments. It provides managers with a centralized dashboard to review requests, monitor departmental budgets, and manage the procurement approval workflow.

## Key Features

- Department-specific procurement request queue.
- Manager dashboard with request statistics and budget information.
- Detailed request review and quotation inspection.
- Forward requests to Finance with a final priority and manager note.
- Reject procurement requests with a rejection reason.
- Request additional information from employees.
- Respond to questions raised by Finance.
- Request status tracking and history.
- Department-level access control.

## Technology Stack

- Node.js
- Express.js
- PostgreSQL
- JWT Authentication
- Role-Based Access Control (RBAC)
- AWS EventBridge integration

## Main API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/manager/summary` | Retrieves manager dashboard statistics |
| GET | `/api/manager/requests` | Retrieves and filters department requests |
| GET | `/api/manager/requests/:id` | Retrieves detailed request information |
| POST | `/api/manager/requests/:id/forward` | Forwards a request to Finance |
| POST | `/api/manager/requests/:id/ask` | Requests additional information from an employee |
| POST | `/api/manager/requests/:id/reject` | Rejects a procurement request |
| POST | `/api/manager/requests/:id/answer` | Responds to Finance questions |

## Security

The service uses authentication and role-based authorization to restrict manager operations. Managers can only access requests associated with their department, helping enforce departmental separation and prevent unauthorized access.

## Local Development

The Manager Service is integrated with the ProcureFlow shared development environment. Refer to the project setup documentation for instructions on configuring dependencies, environment variables, database access, and running the service locally.

