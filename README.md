# PackBack

PackBack is an Option 1 voice agent for student volunteers returning borrowed equipment after an event. A volunteer can create a checklist that matches their kit, name items as they pack, correct a miscount, and hand over a report with shortages and damaged gear.

[Open the Vercel demo](https://packback-ruddy.vercel.app)

## Run locally

1. Install Node.js if needed. There are no packages to install.
2. Open a terminal in this folder and run `node server.mjs`.
3. Open [PackBack on localhost](http://localhost:4173) in **Google Chrome**. Keep the terminal open.
4. Click **Talk to PackBack**, allow microphone access, and speak. PackBack replies aloud. Wait for the reply to finish, then click again for your next turn. Type a reply if microphone access is unavailable.

Voice input uses Chrome’s built-in speech recognition with English (India). It can require an internet connection, and the browser may send audio to its speech service. If you see **Enable offline recognition**, click it to download Chrome’s free on-device language pack once. PackBack automatically uses an installed pack. Voice output uses browser speech synthesis and picks a local English voice when one is available. There are no API keys, subscriptions, sign-ins, or metered cloud accounts.

On Windows with the English (US) desktop speech recognizer installed, the local server also offers **Use Windows speech** under **Microphone settings**. After selecting it, click the microphone to start recording, speak, and click **Finish listening**. The browser sends that short recording to the server on this PC, which transcribes it with Windows speech recognition. This mode works offline and does not retain the audio. Use Chrome speech or typed replies if Windows speech is unavailable.

The Vercel build runs `npm run build` and publishes the browser files in `dist/`. The hosted app uses browser speech, with the optional Chrome language pack on compatible devices. The Windows speech helper is for the local demo because it needs Windows on the same PC. The brief also accepts a shareable video shorter than five minutes in place of a hosted link.

## Try the return workflow

To use your own equipment, select **Create checklist**. Name the checklist and add each item with its expected quantity. Add an optional spoken alias if the team uses a nickname or the browser mishears an item. **Save and use checklist** starts a return for that kit. You can reopen or edit saved checklists from the active-checklist selector. The sample AV checklist is ready for a quick trial.

Use this example for a smoke check. For the submission, ask a student volunteer to use their own words while handling a kit.

1. Say “Both mics are back, the mixer is in the case, and I found one XLR.”
2. When asked about the second cable, say “I found both.” Alternatively, say “the rest is missing” to record the shortage.
3. Say “One of the mics has a cracked clip.”
4. Say “One HDMI cable and one power adapter.”
5. Confirm with “yes” after listening to the summary. Download the handoff report and open it.

Say “add one mixer” or “add two more cables” to increase a count, and “remove one mixer” to subtract one. “Set mixer to one” enters a total. If you report a lower count without saying which you mean, PackBack asks whether to add the quantity or replace the total. “Add remaining cables” fills the gap for that item when a count is already recorded. Say “undo” to reverse the last change. “Add all” prompts you to confirm the entire kit is physically back before changing any counts. The report still requires a separate confirmation.

Use **New return** to reuse the active checklist. After confirming a return, select **Download PDF** for a print-ready handoff with a summary, checklist, and exceptions. Text and CSV are also available. **Reports** keeps the latest ten saved returns in this browser, even when you switch or edit a checklist. Checklists and reports belong to the current browser and site. Draft counts and transcripts live only in the open page.

## How it works

- [kit.mjs](kit.mjs) defines the sample inventory. [checklists.mjs](checklists.mjs) validates custom checklists, builds spoken aliases, and formats reports.
- [agent.mjs](agent.mjs) contains the dialogue prompts and the rules that extract quantities and damage, request clarification, summarize exceptions, and require explicit confirmation before saving.
- [app.mjs](app.mjs) handles speech, transcript, live checklist, browser storage, and the downloadable report.

The dialogue uses rules and browser speech services. There is no LLM prompt or model credential. It works best with concrete item names and quantities. PackBack shows what it heard and asks again when it cannot match a count. Check the review before saving, especially in a noisy room or when several items have similar names.

Run `npm test` for dialogue, checklist validation, and report formatting checks. To run the browser suite, run `npm ci`, start the local server, and run `npm run test:browser` with Google Chrome installed. It covers sample and custom check-ins, checklist editing and switching, PDF, text and CSV downloads, report history, six viewport widths, and reduced motion. Set `PACKBACK_TEST_URL` to run the same checks against a deployment.

## Comsync note

**Who it’s for.** Student event volunteers who need to reconcile borrowed gear while they are already using their hands to pack. I based the workflow on equipment desks that check returned kits for missing pieces. [Example checkout procedure](https://www.radford.edu/humanities-behavioral-sciences/school-of-communication/_documents/desktop-procedures.pdf)

**What broke and what changed.** In manual runs, “add one” replaced the count, a removal carried into the next “add” clause, and an ambiguous lower count overwrote items already checked. PackBack now applies each clause independently and asks whether a lower number means an addition or a new total. It also accepts phrases such as “add two more gifts” and “add the remaining gifts.” Chrome’s default speech service also failed to return a transcript from the test microphone, so the local demo supports the built-in Windows offline recognizer. Transcription still depends on the speaker and room noise.

**Tester feedback.** Pending a real volunteer trial. Replace this line with what the volunteer said or did, and record a concrete phrase or step that slowed them down.

**One more week.** Measure how often volunteers repeat item names or quantities in a noisy room, then use those results to improve the spoken aliases and clarification prompts.

**Tools used.** Codex, Firecrawl for workflow research, browser speech recognition and synthesis, and pdfmake for in-browser PDF export. Plain HTML, CSS, JavaScript, and Node’s built-in HTTP server.

## Submit

Choose **Option 1 — Voice agent**. Share the code folder or repository and its README, plus a shareable recording of a real person using the voice agent under five minutes or a live link. Verify reviewers can open each link. Demo the point where PackBack catches a short count, then show the saved handoff.
