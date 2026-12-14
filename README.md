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

If you want GitHub to run tests and push to Docker Hub automatically on every push to `main`, the workflow is already saved at `.github/workflows/docker-publish.yml`.

> **Important**: Keep `${{ secrets.DOCKERHUB_USERNAME }}` and `${{ secrets.DOCKERHUB_TOKEN }}` inside `.github/workflows/docker-publish.yml` as-is. **Never paste your actual username/token directly into the YAML file** — store them in GitHub **Repository secrets** using the steps below.

### Step 1: Create a Docker Hub Access Token

1. Log in at [hub.docker.com](https://hub.docker.com).
2. Click your **profile avatar** (top-right) → **Account Settings**.
3. In the left menu, open **Personal access tokens** (under **Security**) → click **Generate new token**.
4. Fill in:
   - **Access token description**: e.g. `github-actions`
   - **Access permissions**: select **Read & Write** *(required so GitHub Actions can push images; Read-only will fail)*
5. Click **Generate** and **copy the token** (`dckr_pat_...`) right away (Docker Hub only shows it once).

### Step 2: Add the Username and Token in GitHub Repository Secrets

1. Open **your repository** on GitHub (`https://github.com/<your-github-username>/<your-repo>`).
2. Click the repository **Settings** tab at the top *(not your personal GitHub account settings)*.
3. In the left sidebar, expand **Secrets and variables** → click **Actions**.
4. Make sure the **Secrets** tab is selected, then click **New repository secret** twice to create these two secrets:
   - **Secret 1**
     - **Name**: `DOCKERHUB_USERNAME`
     - **Secret**: your Docker Hub username (lowercase handle, e.g. `johndoe` — *not* your email address)
   - **Secret 2**
     - **Name**: `DOCKERHUB_TOKEN`
     - **Secret**: paste the Docker Hub Personal Access Token (`dckr_pat_...`) from Step 1
5. Click **Add secret** after each one.

### Step 3: Trigger and Verify

Push `.github/workflows/docker-publish.yml` (and your project files) to the `main` branch. Open the **Actions** tab in your GitHub repository to watch **Test & Publish Docker Image** run `node --test`, build for `linux/amd64` and `linux/arm64`, and push `<DOCKERHUB_USERNAME>/daily-budget-pwa:latest` to Docker Hub.

## Publish Container to GitHub (GHCR) & Pull with Compose

You can host the Docker image directly on **GitHub Container Registry (`ghcr.io`)** alongside your code—no Docker Hub account required.

### Option A: Auto-publish via GitHub Actions (recommended)

GitHub provides `GITHUB_TOKEN` automatically, so you do **not** need to add any secrets.

Save the workflow below as `.github/workflows/ghcr-publish.yml` and push to `main`:

```yaml
name: Publish Container to GitHub (GHCR)

on:
  push:
    branches: [main]

permissions:
  contents: read
  packages: write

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

      - name: Log in to GitHub Container Registry
        uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - name: Extract lowercase image metadata
        id: meta
        uses: docker/metadata-action@v5
        with:
          images: ghcr.io/${{ github.repository }}
          tags: |
            type=raw,value=latest
            type=sha

      - name: Build and push
        uses: docker/build-push-action@v6
        with:
          context: .
          platforms: linux/amd64,linux/arm64
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
```

### Option B: Push to GHCR manually from your machine

1. Create a GitHub **Personal access token (classic)** at **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)** with the `write:packages` scope (and `read:packages`).
2. Log in, build, and push (image names on `ghcr.io` must be lowercase):

```bash
echo "<YOUR_GITHUB_PAT>" | docker login ghcr.io -u <your-github-username> --password-stdin
docker build -t ghcr.io/<your-github-username>/<your-repo>:latest .
docker push ghcr.io/<your-github-username>/<your-repo>:latest
```

### Make the package public (if pulling without logging in)

Newly published `ghcr.io` packages are **Private** by default:

1. Open your GitHub repository → right sidebar **Packages** → click your package (`daily-budget-pwa` / repo name).
2. Click **Package settings** (bottom-right) → **Danger Zone** → **Change visibility** → select **Public**.
   *(If you keep it **Private**, run `docker login ghcr.io` on the target server before pulling.)*

### Pull and run with Docker Compose

Create a `compose.yaml` on any server or NAS (like Portainer, Dockge, or Docker CLI) using your `ghcr.io` image:

```yaml
services:
  daily-budget:
    image: ghcr.io/<your-github-username>/<your-repo>:latest
    container_name: daily-budget-pwa
    ports:
      - "8080:80"
    restart: unless-stopped
    read_only: true
    tmpfs:
      - /var/cache/nginx
      - /var/run
```

Then pull and start it:

```bash
docker compose pull && docker compose up -d
```

## Run Tests

```bash
node --test
```
