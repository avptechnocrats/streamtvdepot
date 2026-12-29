# API Documentation - StreamTvDepot V2

## API Overview

The StreamTvDepot API is built with FastAPI and follows RESTful conventions. All responses are JSON formatted and include appropriate HTTP status codes.

### Base URL
```
Development: http://localhost:8001/api/v1
Production: https://api.streamtvdepot.com/api/v1
```

### Authentication
Most endpoints require authentication via Bearer token in the Authorization header:
```
Authorization: Bearer <jwt_token>
```

### Request Headers
All requests should include these headers:
```
Content-Type: application/json
X-Client-Domain: example.com  # Multi-tenant isolation
Authorization: Bearer token   # For protected endpoints
X-Request-ID: uuid           # Optional for tracking
```

---

## API Endpoints

### Content Analytics

Tenant admins with `reports.view` can access `/admin/reports/content-analytics`. The report API is `GET /admin/dashboard/reports/content-analytics`; it accepts `days` (1-365), `content_type`, `search`, `page`, and `page_size` (maximum 500). Results are scoped to the authenticated admin's tenant.

Players send cumulative, ordered session snapshots to `POST /public/playback-analytics?slug=<tenant-slug>`. Mobile obtains a session UUID from `GET /public/playback-analytics/session`. A valid end-user bearer token identifies signed-in viewers; anonymous playback is included in starts and watch time but not unique viewer counts. The web and mobile applications send updates while playing and on playback transitions. Trailers are excluded.

Starts are sessions that reported playing. Watch time is player-reported playing time, attributed to the UTC date of the first accepted snapshot. Completion means the player reported the end of a video or episode; seeking can reach the end. Live peak is an estimate of concurrent sessions based on observed playing intervals and heartbeats, not a count of unique people. Location is included only when the existing trusted geo header is verified. Tracking is best-effort, so interrupted or blocked requests can cause undercounting. Downloads are unavailable until offline download completion is implemented. Historical viewing data cannot be recovered from browser-local watch history.

Analytics endpoints accept anonymous client telemetry, which can be fabricated. Apply rate limits at the trusted public ingress and monitor abuse. Session UUIDs act as unguessable capabilities for updates after a viewer token expires and should not be exposed or logged. The session tables store end-user IDs for signed-in viewers and verified country codes when available; set an appropriate data-retention policy before production use. Automatic retention cleanup is not currently implemented.

For manual deployment, copy the new migration to the backend first and run `docker compose exec -T stv_backend python -m alembic upgrade head` from the live deployment directory. Then deploy the remaining backend changes, tenant-admin frontend, and storefront changes. Release updated mobile builds to collect mobile playback. Do not expect historical metrics or mobile data from older app versions.

### Health Check

#### Check API Health
```http
GET /health
```

**Response:**
```json
{
  "status": "healthy",
  "app": "StreamTvDepot",
  "version": "1.0.0"
}
```

**Status Code:** `200 OK`

---

### Authentication Endpoints

#### Password Recovery And Sessions

Administrator and end-user recovery endpoints return a generic response and never return the reset token. Reset links are sent by email and require a securely configured frontend URL. Recovery requests are limited to three per email address per 15 minutes across all recovery endpoints; Redis must be available.

Password changes and resets invalidate all access tokens, refresh tokens, and outstanding reset links for that account. The security rollout also invalidates existing sessions and legacy unsigned reset links. Users must sign in again, and administrators must resend outstanding team or content-partner invitations.

#### End User Login Verification

Client admins can use **Test SMS** before enabling sign-in. `POST /api/v1/admin/site-settings/sms/test` accepts `phone` in international format (for example, `+12025550123`) and the same `sms` object as the settings PUT. Specify `provider` as `twilio` or `msg91`. Omit a blank secret to reuse that provider's saved credential. Tests send a real, potentially billable SMS without saving the draft or creating a login challenge. A successful response means provider acceptance, not confirmed delivery. The limit is three attempts per tenant per ten minutes; testing requires Redis.

Client admins can select Twilio or MSG91 under **Settings > SMS Settings**. For Twilio Verify, provide the Account SID, Auth Token, and Verify Service SID, enable **Custom Verification Code**, and configure six-digit SMS codes. For MSG91, provide an Auth Key and an OTP Template ID from the MSG91 OTP section; the template must contain `##OTP##`. Secrets are stored encrypted and are never returned by the settings API. Switching providers preserves the other provider's saved settings. Redis and the existing `DRM_FERNET_KEY` must be available to the backend.

The account must be active and email-verified. Login sends one code to email and, when SMS is enabled and the account has a verified phone, sends the same code by SMS. Either delivery can be used to sign in. Password login requires the password and this code; phone login requires a unique verified phone number and this code, and is therefore single-factor authentication. Existing phone numbers are unverified until the user signs in with email and verifies ownership in their account. Changing a number clears its verified status.

Password login starts a challenge instead of returning tokens:

```http
POST /api/v1/auth/user/login
Content-Type: application/json

{"client_slug":"example", "email":"user@example.com", "password":"..."}
```

Phone login starts the same type of challenge:

```http
POST /api/v1/auth/user/phone-otp/send
Content-Type: application/json

{"client_slug":"example", "phone":"+12025550123"}
```

The response contains a `challenge_id` and a generic message. Codes are limited to three requests per identifier per ten minutes and, by default, 1,000 requests per tenant per hour. Set `LOGIN_2FA_TENANT_SEND_LIMIT_PER_HOUR` to adjust the tenant limit for expected traffic and SMS costs. Verification allows five attempts per challenge and ten per identifier per ten minutes. Challenges expire after ten minutes and can be used once. At least one delivery must be accepted; acceptance by SMTP or the SMS provider does not guarantee final delivery.

Phone-login delivery is currently synchronous, so response timing can reveal whether a phone number belongs to an eligible account despite the generic message. Mitigate this before production rollout.

```http
POST /api/v1/auth/user/login/verify
Content-Type: application/json

{"client_slug":"example", "challenge_id":"...", "otp":"123456"}
```

Only successful verification returns access and refresh tokens. The old phone-only verification endpoint returns 410, and email signup verification no longer creates a mobile session. Run the phone-verification migration and deploy the backend, storefront, and updated mobile app together; older clients cannot complete this login flow. Existing sessions are not revoked by this change.

Authenticated phone enrollment uses `POST /api/v1/auth/user/account/phone-verification/send` with the current `password`, followed by `POST /api/v1/auth/user/account/phone-verification/confirm` with the SMS `otp`.

#### Admin Login
```http
POST /api/v1/admin/login
```

**Request Body:**
```json
{
  "email": "admin@example.com",
  "password": "securepassword123"
}
```

**Response (Success):**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "expires_in": 3600,
  "user": {
    "id": 1,
    "email": "admin@example.com",
    "name": "Admin User",
    "role": "admin",
    "tenant_id": 1
  }
}
```

**Status Codes:**
- `200 OK` - Login successful
- `401 Unauthorized` - Invalid credentials
- `404 Not Found` - User not found
- `422 Unprocessable Entity` - Validation error

#### Admin Logout
```http
POST /api/v1/admin/logout
Authorization: Bearer <token>
```

**Response:**
```json
{
  "message": "Logged out successfully"
}
```

**Status Code:** `200 OK`

#### Get Current User
```http
GET /api/v1/admin/me
Authorization: Bearer <token>
```

**Response:**
```json
{
  "id": 1,
  "email": "admin@example.com",
  "name": "Admin User",
  "role": "admin",
  "tenant_id": 1,
  "created_at": "2024-01-15T10:30:00Z",
  "last_login": "2024-04-09T14:22:00Z"
}
```

**Status Codes:**
- `200 OK` - User found
- `401 Unauthorized` - Not authenticated
- `404 Not Found` - User not found

---

### Content Management Endpoints

#### Tenant Content Tags

The admin API provides a shared tag catalog for Videos, Audio, Series, Live TV,
and PPV events. All operations require client-admin authentication and use the
authenticated tenant; tag names are never shared between tenants.

- `GET /api/v1/admin/content/tags?search=news&limit=100` returns `[{"id": "uuid", "name": "News"}]`. Search is case-insensitive; limit defaults to 50 and cannot exceed 100.
- `POST /api/v1/admin/content/tags` with `{"name": "News"}` creates a tag or returns the existing tag for that tenant. Creating tags requires an active tenant plan.
- Content create, update, and response schemas include `tags: string[]`. Names are whitespace-normalized, limited to 80 characters, and deduplicated case-insensitively. A content item supports up to 100 tags.
- Saving content also registers new names in the tenant catalog. Sending `"tags": []` clears an item's tags without deleting catalog entries. Omitting `tags` from a PATCH preserves existing tags.

Apply Alembic revision `o0p1q2r3s4t5` before running the updated backend. Existing
content receives an empty tag list.

#### Series Slider

`GET /api/v1/public/series?slug=<tenant>&series_slider=true&page=1&page_size=30`
returns only Series Slider selections. Published, active, ready, scheduled, and
geo-fencing visibility rules still apply. Category-only series are included when
selected for the slider. Results are paginated.

#### List All Content
```http
GET /api/v1/content
X-Client-Domain: example.com
```

**Query Parameters:**
- `page` (int, default: 1) - Page number for pagination
- `limit` (int, default: 20, max: 100) - Items per page
- `category` (string) - Filter by category
- `search` (string) - Search in title/description
- `sort` (string, default: "-created_at") - Sort field (prefix with - for desc)

**Response:**
```json
{
  "items": [
    {
      "id": 1,
      "title": "Inception",
      "description": "A thief who steals corporate secrets...",
      "category": "movies",
      "thumbnail_url": "https://cdn.example.com/images/inception.jpg",
      "duration": 148,
      "year": 2010,
      "rating": 8.8,
      "status": "published",
      "created_at": "2024-01-01T00:00:00Z",
      "updated_at": "2024-01-01T00:00:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 150,
    "pages": 8
  }
}
```

**Status Codes:**
- `200 OK` - Success
- `400 Bad Request` - Invalid query parameters
- `403 Forbidden` - Tenant mismatch

#### Get Single Content
```http
GET /api/v1/content/:id
X-Client-Domain: example.com
```

**Parameters:**
- `id` (int) - Content ID

**Response:**
```json
{
  "id": 1,
  "title": "Inception",
  "description": "A thief who steals corporate secrets...",
  "category": "movies",
  "thumbnail_url": "https://cdn.example.com/images/inception.jpg",
  "duration": 148,
  "year": 2010,
  "rating": 8.8,
  "status": "published",
  "cast": ["Leonardo DiCaprio", "Marion Cotillard"],
  "director": "Christopher Nolan",
  "genre": ["sci-fi", "thriller"],
  "created_at": "2024-01-01T00:00:00Z",
  "updated_at": "2024-01-01T00:00:00Z"
}
```

**Status Codes:**
- `200 OK` - Content found
- `404 Not Found` - Content not found
- `403 Forbidden` - Access denied

#### Create Content (Admin Only)
```http
POST /api/v1/content
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

**Request Body:**
```json
{
  "title": "Inception",
  "description": "A thief who steals corporate secrets...",
  "category": "movies",
  "thumbnail_url": "https://cdn.example.com/images/inception.jpg",
  "duration": 148,
  "year": 2010,
  "rating": 8.8,
  "cast": ["Leonardo DiCaprio"],
  "director": "Christopher Nolan",
  "genre": ["sci-fi", "thriller"]
}
```

**Response:**
```json
{
  "id": 1,
  "title": "Inception",
  "status": "draft",
  "created_at": "2024-04-09T10:00:00Z"
}
```

**Status Codes:**
- `201 Created` - Content created
- `400 Bad Request` - Validation error
- `401 Unauthorized` - Not authenticated
- `403 Forbidden` - Not an admin

#### Update Content (Admin Only)
```http
PUT /api/v1/content/:id
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

**Request Body:**
```json
{
  "title": "Inception (Updated)",
  "rating": 8.9
}
```

**Response:**
```json
{
  "id": 1,
  "title": "Inception (Updated)",
  "rating": 8.9,
  "updated_at": "2024-04-09T11:00:00Z"
}
```

**Status Codes:**
- `200 OK` - Updated
- `404 Not Found` - Content not found
- `400 Bad Request` - Validation error
- `403 Forbidden` - Not an admin

#### Delete Content (Admin Only)
```http
DELETE /api/v1/content/:id
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

**Response:** (No content)

**Status Codes:**
- `204 No Content` - Deleted
- `404 Not Found` - Content not found
- `403 Forbidden` - Not an admin

#### Publish Content (Admin Only)
```http
PUT /api/v1/content/:id/publish
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

**Response:**
```json
{
  "id": 1,
  "status": "published",
  "published_at": "2024-04-09T11:00:00Z"
}
```

**Status Codes:**
- `200 OK` - Published
- `404 Not Found` - Content not found
- `400 Bad Request` - Already published
- `403 Forbidden` - Not an admin

---

### Tenant Management Endpoints

#### Get Current Tenant
```http
GET /api/v1/tenant
X-Client-Domain: example.com
```

**Response:**
```json
{
  "id": 1,
  "domain": "example.com",
  "name": "Example Store",
  "theme": "dark-gold",
  "settings": {
    "language": "en",
    "timezone": "UTC",
    "features": {
      "reviews": true,
      "comments": true
    }
  },
  "created_at": "2024-01-01T00:00:00Z"
}
```

**Status Codes:**
- `200 OK` - Tenant found
- `404 Not Found` - Tenant not found

#### Update Tenant Settings (Admin Only)
```http
PUT /api/v1/tenant/settings
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

**Request Body:**
```json
{
  "theme": "neon-city",
  "settings": {
    "language": "en",
    "timezone": "America/New_York"
  }
}
```

**Response:**
```json
{
  "id": 1,
  "theme": "neon-city",
  "settings": {
    "language": "en",
    "timezone": "America/New_York"
  },
  "updated_at": "2024-04-09T11:00:00Z"
}
```

**Status Codes:**
- `200 OK` - Updated
- `400 Bad Request` - Validation error
- `403 Forbidden` - Not an admin

---

### User Management Endpoints

#### List Users (Admin Only)
```http
GET /api/v1/users
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

**Query Parameters:**
- `page` (int, default: 1)
- `limit` (int, default: 20)
- `role` (string) - Filter by role

**Response:**
```json
{
  "items": [
    {
      "id": 1,
      "email": "user@example.com",
      "name": "John Doe",
      "role": "user",
      "status": "active",
      "created_at": "2024-01-01T00:00:00Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 50,
    "pages": 3
  }
}
```

#### Get User (Admin Only)
```http
GET /api/v1/users/:user_id
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

#### Create User (Admin Only)
```http
POST /api/v1/users
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

**Request Body:**
```json
{
  "email": "newuser@example.com",
  "name": "New User",
  "password": "SecurePassword123",
  "role": "user"
}
```

**Status Codes:**
- `201 Created` - User created
- `400 Bad Request` - Validation error or email exists
- `403 Forbidden` - Not an admin

#### Update User (Admin Only)
```http
PUT /api/v1/users/:user_id
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

#### Delete User (Admin Only)
```http
DELETE /api/v1/users/:user_id
Authorization: Bearer <admin_token>
X-Client-Domain: example.com
```

---

## Error Responses

### Standard Error Format
```json
{
  "error": "Validation Error",
  "detail": "Field 'title' is required",
  "code": "VALIDATION_ERROR",
  "timestamp": "2024-04-09T10:00:00Z"
}
```

### Common HTTP Status Codes
| Code | Meaning | Typical Cause |
|------|---------|---------------|
| 200 | OK | Successful GET/PUT |
| 201 | Created | Successful POST creating resource |
| 204 | No Content | Successful DELETE |
| 400 | Bad Request | Invalid input/parameters |
| 401 | Unauthorized | Missing/invalid authentication |
| 403 | Forbidden | Insufficient permissions |
| 404 | Not Found | Resource not found |
| 422 | Unprocessable Entity | Validation error |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Server Error | Unexpected error |

---

## Rate Limiting

The API implements rate limiting to prevent abuse:

```
Default: 1000 requests per 15 minutes per IP
Admin endpoints: 5000 requests per 15 minutes per token
```

Rate limit headers in response:
```
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 999
X-RateLimit-Reset: 1712671200
```

---

## Pagination

List endpoints support pagination:

**Request:**
```http
GET /api/v1/content?page=2&limit=25
```

**Response:**
```json
{
  "items": [...],
  "pagination": {
    "page": 2,
    "limit": 25,
    "total": 150,
    "pages": 6,
    "has_next": true,
    "has_prev": true
  }
}
```

---

## Example API Requests

### cURL Examples

#### Get Content
```bash
curl -X GET http://localhost:8001/api/v1/content \
  -H "X-Client-Domain: example.com" \
  -H "Content-Type: application/json"
```

#### Admin Login
```bash
curl -X POST http://localhost:8001/api/v1/admin/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@example.com",
    "password": "password123"
  }'
```

#### Create Content (with token)
```bash
curl -X POST http://localhost:8001/api/v1/content \
  -H "Authorization: Bearer <token>" \
  -H "X-Client-Domain: example.com" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "New Movie",
    "description": "Description",
    "category": "movies"
  }'
```

### JavaScript/Fetch Examples

```typescript
// Get content
const response = await fetch('http://localhost:8001/api/v1/content', {
  headers: {
    'X-Client-Domain': 'example.com',
    'Content-Type': 'application/json'
  }
})
const data = await response.json()

// With authorization
const response = await fetch('http://localhost:8001/api/v1/admin/dashboard', {
  headers: {
    'Authorization': `Bearer ${token}`,
    'X-Client-Domain': 'example.com',
    'Content-Type': 'application/json'
  }
})
const data = await response.json()
```

### Axios Examples

```typescript
import axios from 'axios'

const api = axios.create({
  baseURL: 'http://localhost:8001/api/v1',
  headers: {
    'X-Client-Domain': 'example.com'
  }
})

// Add auth token
api.interceptors.request.use(config => {
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Get content
const { data } = await api.get('/content')

// Create content
const { data } = await api.post('/content', {
  title: 'New Movie',
  description: 'Description'
})
```

---

## Webhook Events (Future)

Webhooks will be available for real-time updates:

```
POST /webhooks/events
- content.created
- content.updated
- content.deleted
- content.published
- user.created
- tenant.updated
```

---

## API Documentation Interface

Access interactive API documentation:

- **Swagger UI**: http://localhost:8001/docs
- **ReDoc**: http://localhost:8001/redoc
- **OpenAPI Schema**: http://localhost:8001/openapi.json

---

## Related Documentation

- **[ARCHITECTURE.md](ARCHITECTURE.md)** - API design patterns
- **[TESTING_DOCUMENTATION.md](TESTING_DOCUMENTATION.md)** - API testing
- **[INSTALLATION.md](INSTALLATION.md)** - Local API setup

---

**Status**: ✅ API v1 Complete
**Next**: See [DEPLOYMENT.md](DEPLOYMENT.md) for production deployment
