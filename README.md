# Tahadhari — Kagua Utapeli

A Swahili-first, offline web app (PWA) that helps Tanzanian social media and mobile-money users spot scams **before** they send money.

## Problem
Scams spread over WhatsApp, SMS, Facebook and Instagram: "nimekosea kutuma pesa", fake prizes, jobs and loans that charge a fee up front, WhatsApp code hijacking, Ponzi "investments", and people pretending to be relatives or M-Pesa/Tigo Pesa/Airtel Money agents.

## What it does
- **Kagua ujumbe**: paste or share a message and get a risk level (high / medium / low), the reasons in Swahili or English, and what to do next.
- **Namba**: check or report a phone number, with a one-tap SMS to **15040** (TCRA's scam reporting line).
- **Jifunze**: short explanations of the most common scam patterns.
- **Waonye kwenye WhatsApp**: share a warning in one tap. This is how the app spreads.
- **Share target**: once installed, the app shows up in Android's "Share" menu, so you can send a WhatsApp message straight to it.
- About 40 KB in total, works offline after the first visit, and sends no data to any server.

## Limitations (read before relying on it)
- Detection is **keyword and pattern rules**, not machine learning. New wording can get past it, and harmless messages can trigger false positives. A "low" result does not mean the message is safe.
- Reported numbers are stored **on your device only**. A shared blocklist that works across users needs a backend with moderation. Without one, anyone could report a competitor's number.
- It doesn't hook into SMS or WhatsApp automatically. Users have to paste or share the message.
- Before launch, the 15040 short code and the sample USSD codes should be confirmed with TCRA or the mobile networks.

## Run
```bash
npm test        # detector tests (Node 18+)
npm start       # serve at http://localhost:8080
```
Deploy the folder to any static host (GitHub Pages, Netlify). Service workers need HTTPS.

## Structure
- `src/detector.js`: scam rules and scoring (shared by the browser and Node)
- `src/app.js`: UI, both languages, local reports
- `sw.js`, `manifest.json`: offline support and installation
- `test/`: detector tests
