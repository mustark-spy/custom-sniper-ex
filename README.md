# Executor Service

Service Node.js qui signe et envoie les transactions en parallèle aux RPCs.

## Déploiement sur Render

1. Crée un Web Service
2. Runtime: Node
3. Build command: `npm ci`
4. Start command: `npm start`
5. Ajoute les variables `.env` via Render Dashboard
6. Ajoute un Secret File `wallet.json` (clé privée en tableau d’octets)
7. Le service écoute sur `/buy` pour recevoir `{ swapTransactionBase64 }`

