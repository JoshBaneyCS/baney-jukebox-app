/**
 * One-time helper to mint a Spotify refresh token for the HOST/admin account.
 *
 * Prereqs:
 *   1. Create a Spotify app at https://developer.spotify.com/dashboard
 *   2. Add a Redirect URI to the app, e.g. http://127.0.0.1:8888/callback
 *   3. export SPOTIFY_CLIENT_ID=... SPOTIFY_CLIENT_SECRET=...
 *      (optionally SPOTIFY_REDIRECT_URI=http://127.0.0.1:8888/callback)
 *
 * Run:
 *   npx tsx scripts/get-spotify-refresh-token.ts
 *
 * Then log in as the HOST Spotify account in the browser window that opens.
 * The script prints SPOTIFY_REFRESH_TOKEN — store it as a SealedSecret, never
 * in git.
 */
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

// Load .env if present (so you can keep client id/secret there).
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI ?? 'http://127.0.0.1:8888/callback';

const SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'playlist-modify-public',
  'playlist-modify-private',
].join(' ');

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('ERROR: set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET first.');
  process.exit(1);
}

const url = new URL(REDIRECT_URI);
const port = Number(url.port || 8888);
const state = randomBytes(8).toString('hex');

const authorizeUrl =
  'https://accounts.spotify.com/authorize?' +
  new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    state,
    show_dialog: 'true',
  }).toString();

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  if (reqUrl.pathname !== url.pathname) {
    res.writeHead(404).end('not found');
    return;
  }
  const code = reqUrl.searchParams.get('code');
  const returnedState = reqUrl.searchParams.get('state');
  if (!code || returnedState !== state) {
    res.writeHead(400).end('Missing/invalid code or state. Close and retry.');
    return;
  }

  try {
    const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
      }),
    });
    const data = (await tokenRes.json()) as { refresh_token?: string; error_description?: string };
    if (!data.refresh_token) {
      res.writeHead(500).end('No refresh token returned: ' + JSON.stringify(data));
      console.error('Token exchange failed:', data);
      process.exit(1);
    }
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(
      '<h2>Success ✅</h2><p>Refresh token printed in your terminal. You can close this tab.</p>',
    );
    console.log('\n=========================================================');
    console.log('SPOTIFY_REFRESH_TOKEN=' + data.refresh_token);
    console.log('=========================================================\n');
    console.log('Store this as a SealedSecret. Do NOT commit it.');
    server.close();
    process.exit(0);
  } catch (err) {
    res.writeHead(500).end('Token exchange error.');
    console.error(err);
    process.exit(1);
  }
});

server.listen(port, () => {
  console.log(`\nListening on ${REDIRECT_URI}`);
  console.log('\nOpen this URL in a browser, signed in as the HOST Spotify account:\n');
  console.log(authorizeUrl + '\n');
});
