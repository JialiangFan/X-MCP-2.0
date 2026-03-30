#!/usr/bin/env node

/**
 * X-MCP 2.0 OAuth 2.0 Authorization Setup
 *
 * Run this once to generate your access token and refresh token:
 *   npx ts-node src/auth.ts
 *
 * Requires CLIENT_ID and CLIENT_SECRET environment variables.
 * Opens a browser for Twitter login, then saves tokens to ~/.x-mcp-tokens.json
 */

import { TwitterApi } from "twitter-api-v2";
import express from "express";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";

const CLIENT_ID = process.env.CLIENT_ID;
const CLIENT_SECRET = process.env.CLIENT_SECRET;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("Error: CLIENT_ID and CLIENT_SECRET environment variables are required.");
  console.error("");
  console.error("Usage:");
  console.error("  CLIENT_ID=xxx CLIENT_SECRET=xxx npx ts-node src/auth.ts");
  process.exit(1);
}

const PORT = 8739;
const CALLBACK_URL = `http://127.0.0.1:${PORT}/callback`;
const TOKEN_FILE = path.join(
  process.env.HOME || process.env.USERPROFILE || ".",
  ".x-mcp-tokens.json"
);

const SCOPES = [
  "tweet.read",
  "tweet.write",
  "users.read",
  "like.read",
  "like.write",
  "offline.access",
];

async function main() {
  const app = express();

  const authClient = new TwitterApi({
    clientId: CLIENT_ID!,
    clientSecret: CLIENT_SECRET!,
  });

  // Generate OAuth 2.0 auth link with PKCE
  const { url, codeVerifier, state } = authClient.generateOAuth2AuthLink(
    CALLBACK_URL,
    { scope: SCOPES }
  );

  let server: ReturnType<typeof app.listen>;

  // Handle callback
  app.get("/callback", async (req, res) => {
    const { code, state: returnedState } = req.query;

    if (!code || typeof code !== "string") {
      res.status(400).send("Authorization failed: no code received.");
      return;
    }

    if (returnedState !== state) {
      res.status(400).send("Authorization failed: state mismatch.");
      return;
    }

    try {
      const {
        accessToken,
        refreshToken,
        expiresIn,
      } = await authClient.loginWithOAuth2({
        code,
        codeVerifier,
        redirectUri: CALLBACK_URL,
      });

      // Save tokens
      const tokenData = {
        accessToken,
        refreshToken,
        expiresAt: Date.now() + (expiresIn ?? 7200) * 1000,
      };

      fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokenData, null, 2), {
        mode: 0o600,
      });

      // Verify by fetching user info
      const userClient = new TwitterApi(accessToken);
      const me = await userClient.v2.me();

      res.send(`
        <html>
          <body style="font-family: system-ui; text-align: center; padding: 50px; background: #15202b; color: #fff;">
            <h1>Authorization Successful!</h1>
            <p>Logged in as <strong>@${me.data.username}</strong></p>
            <p>Tokens saved to <code>${TOKEN_FILE}</code></p>
            <p>You can close this window and set these environment variables:</p>
            <pre style="background: #192734; padding: 20px; border-radius: 8px; text-align: left; display: inline-block;">
ACCESS_TOKEN=${accessToken}
REFRESH_TOKEN=${refreshToken || "(none)"}
            </pre>
          </body>
        </html>
      `);

      console.log("");
      console.log("Authorization successful!");
      console.log(`Logged in as @${me.data.username}`);
      console.log(`Tokens saved to ${TOKEN_FILE}`);
      console.log("");
      console.log("Add these to your environment:");
      console.log(`  export ACCESS_TOKEN="${accessToken}"`);
      if (refreshToken) {
        console.log(`  export REFRESH_TOKEN="${refreshToken}"`);
      }
      console.log("");

      // Shutdown after a short delay
      setTimeout(() => {
        server.close();
        process.exit(0);
      }, 1000);
    } catch (err: any) {
      res.status(500).send(`Authorization failed: ${err.message}`);
      console.error("Token exchange failed:", err.message);
    }
  });

  server = app.listen(PORT, () => {
    console.log("");
    console.log("╔══════════════════════════════════════════════════╗");
    console.log("║           X-MCP 2.0 — OAuth 2.0 Setup          ║");
    console.log("╠══════════════════════════════════════════════════╣");
    console.log("║                                                  ║");
    console.log("║  Open this URL in your browser to authorize:     ║");
    console.log("║                                                  ║");
    console.log("╚══════════════════════════════════════════════════╝");
    console.log("");
    console.log(url);
    console.log("");
    console.log(`Waiting for callback on http://127.0.0.1:${PORT}...`);

    // Try to open browser automatically
    const open =
      process.platform === "darwin"
        ? "open"
        : process.platform === "win32"
          ? "start"
          : "xdg-open";
    require("child_process").exec(`${open} "${url}"`);
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
