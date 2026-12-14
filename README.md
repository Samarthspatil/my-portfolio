# Samarth Patil Portfolio — Docker + MySQL Authentication

This project keeps the original portfolio design and adds a Node.js/Express backend with signup, login, logout, password hashing, rate limiting, CSRF protection, and MySQL-backed sessions.

## Architecture

Browser -> Dockerized Node.js application (EC2) -> private Amazon RDS for MySQL

Docker Hub stores the application image. RDS should be in private subnets and should accept inbound TCP 3306 only from the EC2 application's security group.

## Files

- `public/index.html` — original portfolio with Login and Sign Up navigation links
- `public/auth.html`, `public/auth.js` — authentication interface
- `Samarth_Patil_Portfolio_original.html` — exact original uploaded HTML source
- `server.js` — API, sessions, password hashing, static website server
- `database.sql` — users table
- `Dockerfile` — container image definition
- `compose.yaml` — local/container launch configuration
- `.env.example` — environment variable template

## 1. Prerequisites

Install Docker Desktop (or Docker Engine), Git, and Node.js only if you want to run the app outside Docker. Create a MySQL database (local MySQL for initial testing, then Amazon RDS).

## 2. Configure environment

Copy `.env.example` to `.env` and set the values:

```bash
cp .env.example .env
```

Generate a session secret:

```bash
openssl rand -base64 48
```

Put the generated value in `SESSION_SECRET`. Set `DB_HOST`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` for your MySQL database. Never commit `.env` to GitHub.

For local development, set `NODE_ENV=development`. For deployment set `NODE_ENV=production`.

## 3. Create the database table

Run `database.sql` using a MySQL client connected to your database:

```bash
mysql -h YOUR_DB_HOST -P 3306 -u YOUR_DB_USER -p < database.sql
```

Use a dedicated database user with only the permissions the app needs. The MySQL session store creates its own `sessions` table automatically on first connection.

## 4. Build and run with Docker

```bash
docker build -t samarth-portfolio:1.0 .
docker run -d --name samarth-portfolio --restart unless-stopped \
  --env-file .env -p 3000:3000 samarth-portfolio:1.0
```

Open `http://localhost:3000`. Check backend/database health:

```bash
curl http://localhost:3000/api/health
```

Or use Compose:

```bash
docker compose up -d --build
docker compose logs -f
docker compose down
```

## 5. Push image to Docker Hub

Create a repository on Docker Hub, then:

```bash
docker login
docker tag samarth-portfolio:1.0 YOUR_DOCKERHUB_USERNAME/samarth-portfolio:1.0
docker push YOUR_DOCKERHUB_USERNAME/samarth-portfolio:1.0
```

Do not put database passwords or `.env` inside the image.

## 6. AWS network design

Recommended initial design:
- One VPC, for example `10.0.0.0/16`
- Two public subnets in different Availability Zones for the application/egress design
- Two private database subnets in different Availability Zones
- Internet Gateway attached to the VPC
- Public route table with `0.0.0.0/0` to the Internet Gateway
- Private DB route table with no direct internet route
- RDS DB subnet group containing the two private subnets
- EC2 security group: inbound TCP 80 from the internet (and SSH only from your own IP if SSH is used)
- RDS security group: inbound TCP 3306 **only from the EC2 security group**
- Do not make RDS publicly accessible

For production, put a TLS reverse proxy/load balancer in front of the app so visitors use HTTPS. Do not expose port 3000 publicly in the final setup. Use Systems Manager Session Manager instead of opening SSH where possible.

## 7. Create Amazon RDS for MySQL

Create an RDS MySQL instance in the same VPC, choose the private DB subnet group, disable public access, and attach the RDS security group described above. Copy the RDS endpoint into `DB_HOST`. Use a strong database password and keep credentials in AWS Systems Manager Parameter Store or Secrets Manager for a production deployment rather than baking them into the image.

If using RDS certificate-based TLS, configure the RDS CA certificate in the container and set `DB_SSL=true`. The current application config enables certificate verification when DB_SSL is true; install the current AWS RDS CA bundle and configure the MySQL TLS CA explicitly before enabling this setting in production.

## 8. Launch on EC2

Install Docker on an EC2 instance in the public application subnet (or use a private instance behind a load balancer). Allow inbound web traffic through a load balancer/security group. Pull and run:

```bash
docker pull YOUR_DOCKERHUB_USERNAME/samarth-portfolio:1.0
docker run -d --name samarth-portfolio --restart unless-stopped \
  --env-file .env -p 3000:3000 \
  YOUR_DOCKERHUB_USERNAME/samarth-portfolio:1.0
```

For a direct temporary test, you may browse to `http://EC2_PUBLIC_IP:3000` after allowing TCP 3000 from your own IP only. For public launch, use HTTPS on port 443 through an Application Load Balancer or reverse proxy and do not leave port 3000 open to the world.

## Authentication behavior

- Anyone can create an account through the Sign Up page.
- Passwords are hashed with bcrypt before storage.
- Login sessions are stored in MySQL, not in browser local storage.
- Session cookies are HttpOnly and SameSite=Lax; Secure is enabled in production.
- CSRF token checks protect state-changing authentication endpoints.
- Login and registration attempts are rate-limited.

## Important before production

This is a starter deployment project, not a complete security audit. Add HTTPS before collecting real credentials. Configure and verify RDS TLS with the current AWS CA bundle. Consider email verification, password reset, account deletion, privacy notice, backups, monitoring, and a managed secret store before accepting public users. Keep dependencies updated and review security advisories.

## Troubleshooting

- `DB_HOST` connection timeout: verify VPC/subnets/routes and that the RDS security group allows 3306 from the EC2 security group.
- `Access denied`: verify DB username/password and grants.
- Health endpoint returns 503: inspect `docker logs samarth-portfolio`.
- Browser reports insecure connection: configure HTTPS; do not collect real passwords over plain HTTP.
