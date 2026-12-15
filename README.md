# PackBack

PackBack is an Option 1 voice agent for student volunteers returning borrowed equipment after an event. A volunteer can name items as they pack, correct a miscount, and hand over a report with shortages and damaged gear.

## Run locally

1. Install Node.js if needed. There are no packages to install.
2. Open a terminal in this folder and run `node server.mjs`.
3. Open [PackBack on localhost](http://localhost:4173) in **Google Chrome**. Keep the terminal open.
4. Click **Talk to PackBack**, allow microphone access, and speak. PackBack replies aloud. Wait for the reply to finish, then click again for your next turn. Type a reply if microphone access is unavailable.

Voice input uses Chrome’s built-in speech recognition with English (India). It can require an internet connection, and the browser may send audio to its speech service. If you see **Enable offline recognition**, click it to download Chrome’s free on-device language pack once. PackBack automatically uses an installed pack. Voice output uses browser speech synthesis and picks a local English voice when one is available. There are no API keys, subscriptions, sign-ins, or metered cloud accounts.

On Windows with the English (US) desktop speech recognizer installed, the local server also offers **Use Windows speech**. After selecting it, click the microphone to start recording, speak, and click **Finish listening**. The browser sends that short recording to the server on this PC, which transcribes it with Windows speech recognition. This mode works offline and does not retain the audio. Use Chrome speech or typed replies if Windows speech is unavailable.

The Vercel build runs `npm run build` and publishes the browser files in `dist/`. The hosted app uses browser speech, with the optional Chrome language pack on compatible devices. The Windows speech helper is for the local demo because it needs Windows on the same PC. The brief also accepts a shareable video shorter than five minutes in place of a hosted link.

## Try the return workflow

Use this example for a smoke check. For the submission, ask a student volunteer to use their own words while handling a kit.

1. Say “Both mics are back, the mixer is in the case, and I found one XLR.”
2. When asked about the second cable, say “I found both.” Alternatively, say “the rest is missing” to record the shortage.
3. Say “One of the mics has a cracked clip.”
4. Say “One HDMI cable and one power adapter.”
5. Confirm with “yes” after listening to the summary. Download the handoff report and open it.

To correct an existing entry, say “mixer zero” to set its total, “remove one mixer” to subtract one, or “clear mixer” to ask for the count again. When a removal is unclear, PackBack keeps the existing count and asks you to rephrase.

Use **New return** for another check-in. The latest saved report is stored in this browser and restored on reload. Download reports you need to keep before replacing them with a new saved return. Drafts and transcripts live only in the open page.

## How it works

- [kit.mjs](kit.mjs) defines the expected inventory, counts, and spoken aliases. To adapt it to a test kit, update this file and change the kit reference.
- [agent.mjs](agent.mjs) contains the dialogue prompts and the rules that extract quantities and damage, request clarification, summarize exceptions, and require explicit confirmation before saving.
- [app.mjs](app.mjs) handles speech, transcript, live checklist, browser storage, and the downloadable report.

The dialogue uses rules and browser speech services. There is no LLM prompt or model credential. It works best with concrete item names and quantities. PackBack shows what it heard and asks again when it cannot match a count. Check the review before saving, especially in a noisy room or when several items have similar names.

Run `npm test` for dialogue regression checks, including ambiguous removal, short counts, and explicit confirmation.

## Comsync note

**Who it’s for.** Student event volunteers who need to reconcile borrowed gear while they are already using their hands to pack. I based the workflow on equipment desks that check returned kits for missing pieces. [Example checkout procedure](https://www.radford.edu/humanities-behavioral-sciences/school-of-communication/_documents/desktop-procedures.pdf)

**What broke and what changed.** During a manual run, “remove one mixer” was treated as a count of one, and a transcript that included “remove wire mixer” was silently ignored. PackBack now subtracts clear removal requests and asks for a rephrase when the removal is unclear. Chrome’s default speech service also failed to return a transcript from the test microphone, so the local demo supports the built-in Windows offline recognizer. Transcription still depends on the speaker and room noise.

**Tester feedback.** Pending a real volunteer trial. Replace this line with what the volunteer said or did, and record a concrete phrase or step that slowed them down.

**One more week.** Let clubs load their actual packing lists and measure how often volunteers have to repeat quantities in a noisy room.

**Tools used.** Codex, Firecrawl for workflow research, and browser speech recognition and synthesis. Plain HTML, CSS, JavaScript, and Node’s built-in HTTP server.

## Submit

Choose **Option 1 — Voice agent**. Share the code folder or repository and its README, plus a shareable recording of a real person using the voice agent under five minutes or a live link. Verify reviewers can open each link. Demo the point where PackBack catches a short count, then show the saved handoff.
