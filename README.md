# Daily Budget — Days Remaining (PWA)

A lightweight, offline-first Progressive Web App (PWA) that calculates how much you can spend per day until payday or any configurable target date, with an interactive monthly calendar and expense logging.

## Features

- **Calendar View**: Displays each day's spending allowance from today up to your target date, highlights Today and Payday/Target dates, and shows logged daily expenses.
- **Rollover vs. Even Pace Toggle**: Switch between **`If $0 Spent`** (shows how tomorrow's allowance grows if you spend nothing earlier) and **`Even Pace`** (equal daily split).
- **Smart Today Tracking**: Logging an expense today updates what is left for today without distorting tomorrow's base pace unless you overspend.
- **Settings Tab**:
  - Configure **Remainder Amount Left** and **Currency Symbol**.
  - Choose between **Recurring Monthly Payday** (`1st`–`31st` or `Last day of month`) or a **Custom Target Date**.
  - Toggle whether the target date itself is included in the daily split.
  - Customize week start (`Monday` / `Sunday`), default calendar projection, theme (`System` / `Light` / `Dark`), and auto-deduct behavior.
  - Export/Import JSON backups (all data is stored locally in `localStorage`).
- **Installable PWA**: Works offline via `sw.js` and `manifest.webmanifest`.
- **Ultra-Small Docker Image**: Zero build dependencies; static assets (~90 KB total) served by `nginx:alpine-slim`.

## Run Locally with Docker

### Using Docker Compose (recommended)

```bash
docker compose up -d --build
```

Then open `http://localhost:8080`.

### Using Docker CLI

```bash
docker build -t daily-budget-pwa .
docker run -d --name daily-budget-pwa -p 8080:80 --restart unless-stopped daily-budget-pwa
```

> **PWA Install Note**: Browsers allow Service Workers and PWA installation on `http://localhost` for local testing, and require **HTTPS** when hosted on a remote domain or LAN IP (for example, behind Caddy, Traefik, or Nginx Proxy Manager).

## Push to GitHub

1. Create a new empty repository on GitHub (e.g. `budget-days-remaining`) — leave "Add a README" unchecked.
2. From the project root, initialize Git, commit, and push:

```bash
git init
git add .
git commit -m "Initial commit: Daily Budget PWA and Docker setup"
git branch -M main
git remote add origin https://github.com/<your-github-username>/<your-repo>.git
git push -u origin main
```

For later updates:

```bash
git add .
git commit -m "Describe your changes"
git push
```

## Deploy to Docker Hub

### 1. Build and push from your machine

Replace `<your-dockerhub-username>` with your Docker Hub username:

```bash
docker login
docker build -t <your-dockerhub-username>/daily-budget-pwa:latest .
docker push <your-dockerhub-username>/daily-budget-pwa:latest
```

*(Optional)* Build and push a multi-architecture image (for both `amd64` servers and `arm64` devices like Raspberry Pi or Apple Silicon):

```bash
docker buildx create --use --name multiarch || docker buildx use multiarch
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t <your-dockerhub-username>/daily-budget-pwa:latest \
  --push .
```

### 2. Run the published image on any server

```bash
docker run -d \
  --name daily-budget-pwa \
  -p 8080:80 \
  --restart unless-stopped \
  --read-only \
  --tmpfs /var/cache/nginx \
  --tmpfs /var/run \
  <your-dockerhub-username>/daily-budget-pwa:latest
```

Or in `compose.yaml`, replace `build: .` with:

```yaml
image: <your-dockerhub-username>/daily-budget-pwa:latest
```

Then pull and start on your host:

```bash
docker compose pull && docker compose up -d
```

## Optional: Auto-Publish to Docker Hub via GitHub Actions

If you want GitHub to run tests and push to Docker Hub automatically on every push to `main`:

1. Create a Docker Hub Access Token under **Docker Hub → Account Settings → Personal access tokens**.
2. In your GitHub repo, go to **Settings → Secrets and variables → Actions** and add:
   - `DOCKERHUB_USERNAME`: your Docker Hub username
   - `DOCKERHUB_TOKEN`: the access token
3. Save the workflow below as `.github/workflows/docker-publish.yml`:

```yaml
name: Test & Publish Docker Image

on:
  push:
    branches: [main]

jobs:
  build-and-push:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: "22"

      - name: Run unit tests
        run: node --test

      - name: Set up Docker Buildx
        uses: docker/setup-buildx-action@v3

      - name: Log in to Docker Hub
        uses: docker/login-action@v3
        with:
          username: ${{ secrets.DOCKERHUB_USERNAME }}
          password: ${{ secrets.DOCKERHUB_TOKEN }}

      - name: Build and push
        uses: docker/build-push-action@v6
        with:
          context: .
          platforms: linux/amd64,linux/arm64
          push: true
          tags: |
            ${{ secrets.DOCKERHUB_USERNAME }}/daily-budget-pwa:latest
            ${{ secrets.DOCKERHUB_USERNAME }}/daily-budget-pwa:${{ github.sha }}
```

## Run Tests

```bash
node --test
```
