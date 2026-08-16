# AetherDrop Backend Server & Relay Network API

> **High-Performance Express + MongoDB + Backblaze B2 Backend Architecture**  
> Dual-runtime compatibility (Node.js standalone & Vercel Serverless) featuring RBAC, DDoS protection, tiered rate limiting, dynamic size-weighted file retention crons, and an admin telemetry dashboard.

---

## 1. System Architecture & Tech Stack

```
                             ┌───────────────────────────────┐
                             │    AetherDrop Client (React)   │
                             └───────────────┬───────────────┘
                                             │ HTTPS
                                             ▼
                             ┌───────────────────────────────┐
                             │  Express Gateway / Vercel API  │
                             │  - Helmet Security Headers    │
                             │  - Tiered Rate Limiters       │
                             │  - JWT & RBAC Middleware      │
                             └───────┬───────────────┬───────┘
                                     │               │
                     Text & Metadata │               │ 50MB File Streams
                                     ▼               ▼
                       ┌───────────────────┐   ┌───────────────────────────┐
                       │   MongoDB Atlas   │   │  Backblaze B2 (S3 API)    │
                       │ - Users (RBAC)    │   │ - Encrypted File Payloads │
                       │ - Text Snippets   │   │ - Multi-part 50MB Objects │
                       │ - Drop Metadata   │   │ - S3-Compatible Buckets   │
                       │ - Telemetry & Logs│   └───────────────────────────┘
                       └───────────────────┘                 ▲
                                     ▲                       │ Batch Delete
                                     └───────────┬───────────┘
                                                 │
                                     ┌───────────────────────┐
                                     │ Vercel Serverless Cron │
                                     │  /api/cron/cleanup    │
                                     └───────────────────────┘
```

- **Runtime**: Node.js 18+ (ES Modules) & Vercel Serverless Function (`api/index.js`).
- **Framework**: Express.js with Helmet, CORS, and Morgan.
- **Database**: MongoDB Atlas via Mongoose ODM (Stores text, code snippets, metadata, audit logs, and users).
- **Object Storage**: Backblaze B2 Cloud Storage via S3 API (`@aws-sdk/client-s3`) for files up to 50MB.
- **Authentication**: JWT (JSON Web Tokens) with bcryptjs (12 rounds) password hashing.
- **Scheduling**: Vercel Native Cron Jobs (`vercel.json`) with Bearer token authentication.

---

## 2. Backblaze B2 Setup & Environment Variables

### How to obtain Backblaze B2 Credentials:
1. Log in to [Backblaze B2 Console](https://secure.backblaze.com/b2_buckets.htm).
2. Create a Bucket (e.g. `aetherdrop-vault`). Set bucket privacy to **Public** or **Private** (AetherDrop supports presigned URLs & direct streams).
3. Note your bucket's **Endpoint** (e.g. `s3.us-east-005.backblazeb2.com` or `s3.us-west-004.backblazeb2.com`).
4. Go to **Application Keys** and click **Add a New Application Key**.
5. Copy your **`keyID`** (`B2_APPLICATION_KEY_ID`) and **`applicationKey`** (`B2_APPLICATION_KEY`).

### `.env` File Configuration:

```ini
# Server Setup
PORT=5000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173

# MongoDB Atlas Connection URI
MONGODB_URI=mongodb+srv://<username>:<password>@cluster.mongodb.net/aetherdrop?retryWrites=true&w=majority

# JWT Authentication
JWT_SECRET=your_super_secret_jwt_signing_key_here
JWT_EXPIRES_IN=7d

# Backblaze B2 (S3-Compatible Object Storage)
B2_APPLICATION_KEY_ID=your_backblaze_key_id
B2_APPLICATION_KEY=your_backblaze_application_key
B2_BUCKET_NAME=aetherdrop-vault
B2_REGION=us-east-005
B2_ENDPOINT=https://s3.us-east-005.backblazeb2.com
B2_DOWNLOAD_URL=https://f005.backblazeb2.com/file

# Database & Storage Limits
# 50GB Database Limit in bytes (50 * 1024 * 1024 * 1024 = 53687091200)
MAX_STORAGE_LIMIT_BYTES=53687091200

# Vercel Serverless Cron Secret
CRON_SECRET=your_secure_random_cron_secret_token

# Admin Master Secret Key (For initial admin bootstrapping)
ADMIN_REGISTRATION_KEY=admin_master_setup_secret_key_88x
```

---

## 3. Dynamic Size-Weighted Retention Algorithm

To prevent server storage exhaustion while maintaining a dependable buffer:
- **Minimum Buffer**: Guaranteed **15 days (360 hours)** for any file.
- **Text Snippets & Small Files (< 1MB)**: **30 days** retention.
- **Medium to Large Files (1MB - 50MB)**: Scales linearly down from 30 days to 15 days according to payload size:

$$\text{Retention Days} = \max\left(15,\, 30 - \left(\frac{\text{fileSizeInMB}}{50}\right) \times 15\right)$$

| Payload Size | Retention Lifespan | Description |
|---|---|---|
| **0 - 1 MB** (Text / Code / Small docs) | **30.0 Days** | Maximum retention |
| **10 MB** (High-res images / PDFs) | **27.0 Days** | Standard medium decay |
| **25 MB** (Archives / Datasets) | **22.5 Days** | Accelerated decay |
| **50 MB** (Max Universal Capacity) | **15.0 Days** | Base safety buffer maintained |

*(If a user explicitly chooses a shorter ephemeral expiry like `15m`, `1h`, `12h`, or `24h`, the shorter duration is honored).*

---

## 4. Role-Based Access Control (RBAC)

| Capability | Guest (Anonymous) | User (Authenticated) | Admin (Superuser) |
|---|:---:|:---:|:---:|
| Upload Public Files (50MB) | ✅ | ✅ | ✅ |
| Upload Public Text / Code | ✅ | ✅ | ✅ |
| Retrieve by 6-Digit PIN | ✅ | ✅ | ✅ |
| Ephemeral Burn-on-Read | ✅ | ✅ | ✅ |
| Custom PIN Lock / Password | ❌ | ✅ | ✅ |
| Personal Vault & History | ❌ | ✅ | ✅ |
| Delete Own Relays | ❌ | ✅ | ✅ |
| View Admin Dashboard & Telemetry | ❌ | ❌ | ✅ |
| Manage Users & Storage Quotas | ❌ | ❌ | ✅ |
| Global Purge Any Payload | ❌ | ❌ | ✅ |
| Trigger Manual Cleanup Cron | ❌ | ❌ | ✅ |

---

## 5. API Routes Reference

### 🔐 Authentication (`/api/auth`)

#### `POST /api/auth/register`
- **Rate Limit**: 120 req / 15 min
- **Body**:
  ```json
  {
    "username": "relaymaster",
    "email": "master@aether.mesh",
    "password": "SecurePassword123!",
    "adminKey": "admin_master_setup_secret_key_88x"
  }
  ```
- **Response**: `201 Created` with JWT token and user profile.

#### `POST /api/auth/login`
- **Body**:
  ```json
  {
    "loginOrEmail": "master@aether.mesh",
    "password": "SecurePassword123!"
  }
  ```
- **Response**: `200 OK` with JWT token.

#### `GET /api/auth/me`
- **Headers**: `Authorization: Bearer <token>`
- **Response**: Current user profile and personal storage used.

---

### 📦 Drops & Relay Network (`/api/drops`)

#### `POST /api/drops/create`
- **Rate Limit**: 20 uploads / 15 min per IP (DDoS protection)
- **Headers**: `Content-Type: multipart/form-data`, optional `Authorization: Bearer <token>`
- **Form Fields**:
  - `type`: `'files'` or `'text'`
  - `files`: File attachments (up to 10 files, max 50MB total)
  - `textContent`: String (if `type === 'text'`)
  - `textTitle`: String (optional)
  - `syntax`: `'plaintext'`, `'javascript'`, `'python'`, `'json'`, `'sql'`, `'markdown'`
  - `burnAfterRead`: `'true'` or `'false'`
  - `pinLock`: String (optional secondary password)
  - `userRequestedSeconds`: Number (e.g. 3600 for 1 hour)

#### `POST /api/drops/lookup/:pin`
- **Rate Limit**: 10 attempts / 10 min per IP (Brute-force protection)
- **Body**: `{ "pinLock": "optionalPassword" }`
- **Response**: Decrypted payload. If `burnAfterRead` is true, automatically purges payload from Backblaze B2 and MongoDB.

#### `GET /api/drops/my-drops`
- **Headers**: `Authorization: Bearer <token>`
- **Response**: List of active drops owned by the user.

#### `DELETE /api/drops/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Response**: Permanently deletes files from Backblaze B2 and updates user storage quota.

---

### 🛡️ Admin Dashboard & Telemetry (`/api/admin`)
*All admin endpoints require `Authorization: Bearer <admin_token>` and `role: 'admin'`.*

#### `GET /api/admin/dashboard`
- **Response**: Real-time storage consumption vs 50.0 GB quota limit, user counts, and audit logs.

#### `GET /api/admin/users`
- **Response**: Paginated user directory with individual storage usage (MB) and ban toggles.

#### `GET /api/admin/drops`
- **Response**: Global directory of active drops.

#### `DELETE /api/admin/drops/:id`
- **Response**: Administrative global purge from Backblaze B2 and MongoDB.

---

### ⏰ Serverless Cleanup Cron (`/api/cron`)

#### `GET /api/cron/cleanup` or `POST /api/cron/cleanup`
- **Headers**: `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <CRON_SECRET>`
- **Response**:
  ```json
  {
    "success": true,
    "message": "Serverless size-weighted cleanup completed successfully.",
    "purgedCount": 14,
    "b2FilesDeleted": 26,
    "reclaimedBytes": 482000000,
    "reclaimedMB": "459.67",
    "timestamp": "2026-08-15T02:30:00.000Z"
  }
  ```

---

## 6. Vercel Serverless Deployment

1. **Deploy to Vercel**:
   ```bash
   vercel
   ```
2. **Configure Environment Variables** in Vercel Project Settings:
   - `MONGODB_URI`
   - `JWT_SECRET`
   - `B2_APPLICATION_KEY_ID`
   - `B2_APPLICATION_KEY`
   - `B2_BUCKET_NAME`
   - `B2_REGION`
   - `B2_ENDPOINT`
   - `CRON_SECRET`
   - `MAX_STORAGE_LIMIT_BYTES`
   - `ADMIN_REGISTRATION_KEY`
3. **Vercel Cron Automation**:
   - The included [vercel.json](file:///c:/Users/ghosh/OneDrive/Desktop/Antigravity/server/vercel.json) schedules size-weighted cleanups daily at midnight UTC (`"schedule": "0 0 * * *"`), fully compliant with Vercel's Hobby free tier limits. External schedulers like `cron-job.org` are supported for more frequent execution via `?secret=`.
