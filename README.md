# EQ Coach · Emotional Intelligence and Communication Practice v2.1.1

[**Open EQ Coach →**](https://airzhixian-cloud.github.io/eq-coach/) · [Model settings](https://airzhixian-cloud.github.io/eq-coach/#model) · [Save and sync](https://airzhixian-cloud.github.io/eq-coach/#sync) · [Deploy the sync service](SYNC.md)

Turn a difficult conversation into a scenario you can edit. Try out different responses, then put what you’ve practiced to use in a real conversation. EQ Coach runs in your browser using plain HTML, CSS, and JavaScript. Pick a scenario to practice locally without installing anything or creating an account.

## Save and sync

Open **Settings → Save and Sync** to see how many records you have on this device. You can save your work in three ways.

| Method | How it works |
| --- | --- |
| Local storage (default) | Records stay in this browser. You don’t need an account, and the app won’t upload your records automatically. |
| Encrypted file backup | Set a backup password and export a file. On another device, enter the same password and select **Restore from File**. No server is required. |
| Server sync | [Deploy a standalone service](SYNC.md) or use an EQ Coach service you trust. Enter the service URL, register with an invitation code, and sign in. Select **Upload to Server** on your original device. On the new device, sign in and select **Restore to This Device**. |

GitHub Pages hosts only the web app. You can run the sync service with [Docker Compose](deploy/README.md) or Python. The browser encrypts your journal entries, custom scenarios, favorites, practice records, and plans before exporting them to a file or uploading them to the server. Sync excludes model settings, API keys, recordings, and unsaved conversations.

**Uploading or restoring replaces all records at the destination.** Back up anything you want to keep first. The app doesn’t merge records automatically. If versions conflict, refresh and choose which way to sync. You can’t recover encrypted records if you forget your password.

## Quick start

For local practice, open `index.html` directly. To use server sync, open the hosted app or start a static file server from the project directory.

```sh
python3 -m http.server 3000 --bind 127.0.0.1
```

Open `http://127.0.0.1:3000/` in your browser. If you need the microphone, use a local server or HTTPS. Even in the same browser, different protocols, domains, and ports have separate local storage. To keep using your existing records, return to the same address in the same browser.

- **Local practice.** Pick a built-in scenario and select **Start Local Practice**. The app provides scripted dialogue, keyword prompts, and sample responses. You can also create scenarios by hand, keep a journal, schedule reviews, and record actions you’ve taken.
- **AI practice.** In **Settings → Model and Voice**, enter the API base URL, API key, and a model name available to your API project. Test the connection and save your settings. The service must allow cross-origin browser requests, support either Chat Completions or Responses, and return a JSON object when prompted. If the service requires a secret application key, use your own gateway with authentication.
- **Voice.** By default, the browser handles dictation and read-aloud playback. Support depends on the browser, installed language packs, network, and microphone permissions. You can also select the same API’s `/audio/transcriptions` and `/audio/speech` endpoints in Settings. Their default models are `whisper-1` and `tts-1`, respectively. Dictation fills in a draft for you to review and send manually.

## Test the model connection

1. For OpenAI, enter `https://api.openai.com/v1` as the base URL and start with **Auto** for the endpoint. Leave `/chat/completions` and `/responses` off the base URL. The test sends a message asking the selected service to return `{"ok":true}` and may incur a charge.
2. For `gpt-6.3-astra`, the app omits `temperature` and `response_format`. In Auto mode, if OpenAI explicitly rejects Chat Completions, the app tries Responses with the same model and reuses the working endpoint for the rest of the page session. Responses requests set `store: false`. If another model explicitly rejects an optional parameter, the app removes that parameter and retries.
3. Check the endpoint, elapsed time, and whether the model ID returned by the service matches your selection. The app won’t switch endpoints automatically if you select one manually or use a custom base URL. If your service supports only Responses, select it directly. When the test succeeds, select **Save Settings**.
4. If you see a model name or permissions error, check which model IDs your API project can access. Contact your provider about key, organization verification, or quota issues. When asking for troubleshooting help, share only the error message and endpoint details shown on the page. Keep your key and full network logs private.

## Practice a conversation

1. In **Scenario Practice**, describe an event or paste a chat transcript. Check for private information before selecting **Generate Scenario with AI**. Review the known facts, feelings, assumptions for the simulation, roles, and goals. Select the save option to find the scenario later under **My Scenarios**.
2. Pick one of 18 built-in scenarios or one of your own. Set the difficulty and choose the skills you want to practice. You can role-play a conversation, switch roles, simulate a group discussion, or try a line again. In group mode, respond to one character or to two at once.
3. After practice, you can assess yourself before reading the coach’s observations. The AI rates two specific behaviors on a 1–5 scale and quotes your words as evidence. It leaves a rating blank if there isn’t enough evidence. The ratings apply only to this session. Pick a key line and try again with a different strategy or a higher difficulty level.
4. In **Emotion Journal**, record each emotion and its intensity. Separate facts from thoughts, then note physical sensations, needs, and actions. Request feedback on the entry itself or copy it into a local draft and turn it into a practice scenario.
5. The **Skills Toolkit** covers nine skills across six areas. Four focus on recognizing, understanding, using, and regulating emotions. The other two cover empathy and social awareness, and interpersonal communication. **My Growth** shows your activity and records for each behavior over the past 7, 30, 90, or 365 days.
6. Create a personal plan from a skill card, a session review, or **My Growth**. You can also select **AI-Recommended Plan** and edit the five tasks before adding them. Once you finish a session and review the feedback, the app schedules the next session. The intervals are 1, 2, 4, and 7 days, with a change of scenario for sessions 3 and 5. Update your practice log with what you tried in real life and how it went.

## Local records and data sent to services

- EQ Coach still reads older `eq.cfg`, `eq.diary`, and `eq.practiceLog` records. You can view past ratings across the original five dimensions in your history. The app stores custom scenarios in `eq.scenes`, favorites in `eq.favorites`, and plans in `eq.plans`.
- By default, a newly entered API key lasts only for the current page session. Select **Remember Key** to save it in your browser’s local storage. To remove it, clear the field and save. The app sends the key with model requests to the service you configured.
- The app automatically saves practice summaries and behavior ratings locally. Self-assessments and full conversations last only for the current page session. You can choose to keep both your original line and your revised version. Journal entries are saved locally first. Requesting feedback sends the selected entry.
- Scenario generation sends the material you enter. AI conversations and reviews send the relevant scenario and dialogue. Weekly reports and plan recommendations send practice summaries, ratings, and follow-up notes from the past seven days. Clear **Include Journal Entries from the Last 7 Days** to exclude your journal. The contact information filter recognizes only common formats. Check names and other identifying details yourself.
- Browser voice services may process speech or text online. If you select API voice services, the app sends recordings and text for read-aloud playback to the configured audio service. This also applies when you choose to use those features during local practice.
- Deleting local records affects only the current browser. Each external service handles data it has already received under its own policies.
- Your sync sign-in lasts only for the current page session. If you delete local records, the server copy remains until you manually upload new records, clear the server records, or delete your sync account.

## Run the tests

The browser regression tests use Playwright for Python and Chromium. Each test starts its own local server and browser context and controls the model responses. You don’t need a real API key.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 tests/test_app.py -v
python3 tests/test_models.py -v
```

Install the sync dependencies and run the full suite from the repository root. Sync tests use only temporary SQLite databases and local ports.

```sh
python3 -m pip install -r requirements-sync.txt httpx
python3 -B -m unittest discover -s tests -v
```
