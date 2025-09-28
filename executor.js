/**
 * executor.js
 * Service "hot-path" : signe et envoie les transactions en parallèle aux RPCs
 *
 * ENV requis :
 *  KEYPAIR_PATH=/etc/secrets/wallet.json   # Secret File Render (clé privée en array d’octets)
 *  RPC_ENDPOINTS=https://rpc1,https://rpc2  # RPC principal + fallback (séparés par virgule)
 *  SKIP_PREFLIGHT=false
 *  EXECUTOR_PORT=${PORT}   # Render fournit automatiquement $PORT
 */

import 'dotenv/config';
import express from 'express';
import bodyParser from 'body-parser';
import fs from 'fs';
import fetch from 'node-fetch';
import { VersionedTransaction, Keypair } from '@solana/web3.js';

// ------------------ Config ------------------
const PORT = process.env.EXECUTOR_PORT || process.env.PORT || 4000;
const KEYPAIR_PATH = process.env.KEYPAIR_PATH;
const RPC_ENDPOINTS = (process.env.RPC_ENDPOINTS || 'https://api.mainnet-beta.solana.com')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
const SKIP_PREFLIGHT = process.env.SKIP_PREFLIGHT === 'true';

// ------------------ Wallet ------------------
if (!KEYPAIR_PATH || !fs.existsSync(KEYPAIR_PATH)) {
  console.error('Executor: KEYPAIR_PATH not set or file missing');
  process.exit(1);
}
const secret = JSON.parse(fs.readFileSync(KEYPAIR_PATH, 'utf8'));
const wallet = Keypair.fromSecretKey(Uint8Array.from(secret));
console.log('Executor loaded wallet pubkey:', wallet.publicKey.toBase58());

// ------------------ Express ------------------
const app = express();
app.use(bodyParser.json({ limit: '2mb' }));

// Health check
app.get('/', (req, res) => res.send({ ok: true, service: 'executor', pubkey: wallet.publicKey.toBase58() }));

/**
 * POST /buy
 * body: { swapTransactionBase64: string, skipPreflight?: boolean }
 */
app.post('/buy', async (req, res) => {
  try {
    const { swapTransactionBase64, skipPreflight } = req.body;
    if (!swapTransactionBase64) {
      return res.status(400).send({ error: 'missing swapTransactionBase64' });
    }

    // Désérialisation
    const txBuf = Buffer.from(swapTransactionBase64, 'base64');
    const vtx = VersionedTransaction.deserialize(txBuf);

    // Signature
    vtx.sign([wallet]);
    const raw = vtx.serialize();
    const raw64 = raw.toString('base64');

    // Envoi parallèle
    const sendPromises = RPC_ENDPOINTS.map(async (rpc) => {
      try {
        const body = {
          jsonrpc: '2.0',
          id: 1,
          method: 'sendRawTransaction',
          params: [
            raw64,
            { skipPreflight: skipPreflight ?? SKIP_PREFLIGHT }
          ]
        };
        const r = await fetch(rpc, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          timeout: 5000
        });
        const j = await r.json();
        return { rpc, result: j };
      } catch (e) {
        return { rpc, error: e.message };
      }
    });

    const results = await Promise.all(sendPromises);
    const sigs = results
      .map(r => (r.result && r.result.result) ? r.result.result : null)
      .filter(Boolean);

    res.send({
      ok: true,
      results,
      sig: sigs[0] || null
    });
  } catch (e) {
    console.error('executor error', e);
    res.status(500).send({ error: e.message });
  }
});

// ------------------ Start ------------------
app.listen(PORT, () => {
  console.log(`Executor listening on :${PORT} with ${RPC_ENDPOINTS.length} RPC endpoints`);
});
