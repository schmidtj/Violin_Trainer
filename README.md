# Violin Buddy

A practice companion for a young Suzuki violin student. It runs entirely in the browser and keeps all progress on this computer.

- **Explore** shows the note she plays on the staff and the fingerboard, with a tuning meter and an open-string tuner.
- **Games** teach note reading: name the note, find it on the fingerboard, and play it. Missed notes come back more often.
- **Songs** listen while she plays a Book 1 piece, follow along note by note, and flag wrong or out-of-tune notes as they happen.
- **Grown-ups** (PIN protected) shows practice history, trouble spots, tuning tendencies, the skill path, a song editor, and backup.

## Run it

```sh
pnpm install
pnpm dev
```

Open http://localhost:5173 in Chrome and allow the microphone when asked.

## Develop

```sh
pnpm check   # typecheck, lint, tests
pnpm build   # production build in dist/
```

In development, add `?sim` to any listening page (for example `/songs/twinkle?sim`) to get a clickable virtual violin that feeds notes in place of the microphone. `/dev` shows every drawing component with sample data.
