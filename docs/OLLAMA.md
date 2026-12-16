# Using Ollama (and other local servers) with Jarvis

Jarvis runs on Cloudflare, so its server cannot see `http://localhost:11434` on your computer. There are two ways to connect a model you run yourself. Pick one when you add the connection in **Settings → Providers**.

| Question | From this browser | Through the server |
|---|---|---|
| Who calls the model | Your browser, directly | The Jarvis Worker |
| Address | `http://localhost:11434/v1` or a LAN address | A public `https://` address, usually a tunnel |
| Works when | You use Jarvis on the computer (or network) running Ollama | Anywhere, from any device |
| Key | None stored | Optional, stored encrypted |
| Setup | Allow Jarvis's origin in Ollama (`OLLAMA_ORIGINS`) | Run a tunnel |

Conversations are saved on the server either way. With the browser option, Jarvis sends your messages to Ollama from the page and then saves the reply, so the server never calls your machine.

## Option 1: from this browser

1. **Let Jarvis call Ollama.** Browsers only let a page call another origin if that origin allows it (CORS). Start Ollama with Jarvis's address in `OLLAMA_ORIGINS`:

   - **macOS (app):** `launchctl setenv OLLAMA_ORIGINS "https://jarvis.tomtarpeydev.workers.dev"`, then quit and reopen Ollama.
   - **Linux (systemd):** `sudo systemctl edit ollama.service`, add the lines below, then `sudo systemctl restart ollama`:
     ```ini
     [Service]
     Environment="OLLAMA_ORIGINS=https://jarvis.tomtarpeydev.workers.dev"
     ```
   - **Windows:** add a user environment variable `OLLAMA_ORIGINS` with the same value (Settings → System → About → Advanced system settings → Environment Variables), then quit Ollama from the tray and start it again.
   - **One-off from a terminal:** `OLLAMA_ORIGINS=https://jarvis.tomtarpeydev.workers.dev ollama serve`

   Use your own Jarvis address if you host it elsewhere, and add `http://localhost:5173` when developing. Separate several origins with commas.

2. **Add the connection.** In Settings → Providers, choose **Ollama**, then **From this browser**. Enter `http://localhost:11434/v1` and save.

3. **Check it.** The connection card says **Reachable from this browser** with the number of models it found. If it says it cannot reach Ollama, check that Ollama is running and that `OLLAMA_ORIGINS` includes the exact address in your browser's address bar (scheme and host, no trailing slash).

4. **Pick a model** under Default model. The list comes from your Ollama (`ollama pull llama3.2` to add one).

### Browser rules worth knowing

- **Mixed content.** Jarvis is served over `https://`. Browsers block an `https://` page from calling plain `http://` addresses, except `localhost` and `127.0.0.1`, which count as secure. So `http://localhost:11434` works, but `http://192.168.1.20:11434` (another machine on your network) is blocked. For another machine, put it behind `https://` (a tunnel, or a reverse proxy with a certificate).
- **Local network access prompt.** Recent Chrome versions ask before a public site talks to your computer or network. Allow it for Jarvis, or the check fails as "not reachable".
- **Only on that computer.** Your phone cannot reach your laptop's `localhost`. Use option 2 for other devices.

### Other local servers

The same option works for any OpenAI-compatible server on your machine. Choose **Custom (OpenAI-compatible)**, then **From this browser**:

- **LM Studio:** start the local server and turn on **Enable CORS**. Address `http://localhost:1234/v1`.
- **llama.cpp server:** `llama-server -m model.gguf --port 8080` (it sends CORS headers by default). Address `http://localhost:8080/v1`.

## Option 2: through the server (a tunnel)

Give Ollama a public `https://` address and let the Worker call it. This works from any device.

**Cloudflare Tunnel (quick, temporary address):**

```sh
cloudflared tunnel --url http://localhost:11434 --http-host-header localhost:11434
```

It prints an address like `https://random-words.trycloudflare.com`. Add an **Ollama** connection, choose **Through the server**, and enter that address with `/v1` on the end. `--http-host-header` matters: Ollama refuses requests whose `Host` header is not its own.

**Cloudflare Tunnel (permanent address):** create a named tunnel (`cloudflared tunnel create ollama`), route a hostname you own to it, and set `httpHostHeader: localhost:11434` on the ingress rule. Protect it with Cloudflare Access (a service token) and enter the token as the connection's key, because anyone who learns the address can otherwise use your Ollama.

Jarvis refuses server connections to private, loopback and link-local addresses, so `http://localhost` or a LAN IP is rejected in this mode on purpose (RISK-04).

## Troubleshooting

| What you see | Likely cause |
|---|---|
| "Not reachable from this browser" | Ollama not running, `OLLAMA_ORIGINS` missing or misspelled, or the local network prompt was denied |
| Works on your laptop, not on your phone | Browser connections only reach the computer you are on; use a tunnel |
| "The provider does not know this model" | Pull the model first (`ollama pull <name>`) or pick one from the list |
| Tunnel connection fails with 403 | Missing `--http-host-header localhost:11434` |
| Replies stop part-way | The model ran out of context or memory; check `ollama ps` and the Ollama log |
