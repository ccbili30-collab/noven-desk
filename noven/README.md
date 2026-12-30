# Standalone Noven

English | [中文](README.zh.md)

Select the door under Start creating or pull it vertically. Choose New project. The top half takes a name. Type one or press Enter to use the suggestion. If chat connects while you type, the next character still goes into the project name. The strip below it lets you choose a computer or enable Git. Long computer names wrap so you can still see which one you selected. Open local stays in the lower half. When the first project opens, the name field expands as the photo fades and the canvas comes into view. Where a directory picker is available, select Open local on the door to edit an existing folder in place.

In the sidebar, select New or pull it sideways to choose Projects or Assistants. Both headings stay in place. The plus beside each takes you directly to its actions. Click an empty background or press Escape to go back one step. On the canvas, the square plus opens a name field. Select Document to change the type. Double-click a document to open it. Closing returns you to the same sticker.

The sidebar keeps your project order. It assigns different covers to the first 18 projects by default. A cover stays with its project when the project moves. If it cannot save a move, pin, grouping or cover, it keeps the previous arrangement and tells you. Select a project to switch, or use its arrow to expand it. Reopening prepares the last folder with the tree collapsed. Opening a document from the tree ends any pending sticker animation. When reopening a local project, Noven checks the identity of the last folder and open document or source file. Only confirmed originals reopen. A document returns to the view you chose, including the selection in its source. An unreadable folder elsewhere in the project does not prevent an exact match. A web program never starts during restoration. The standalone app works without the desktop chat service.

Hover over a preset on an empty canvas to preview it. Click the preview to name the new theme. Choose Blank canvas and use the square plus to start writing. Select the project name in the sidebar to return home. Automatic layouts center short groups on project home pages and in ordinary folders. Longer groups start at the top. Themes and manual arrangements keep their positions.

You can work independently. To connect a local assistant, select Set up assistants under Start creating or open the assistant settings.

## Open the app

On a Mac with a local build, double-click `release/Noven.app`. To build on another computer, copy this directory alone. You can regenerate `node_modules`, `dist` and `release`.

To run from source, install Node.js 22.19 or newer on the 22.x line, or Node.js 24 and later, with npm. Run the following command in this directory. It installs the dependencies on first launch.

```sh
node scripts/launch.mjs desktop
```

| Task | Command in this directory |
|---|---|
| Open a browser preview | `node scripts/launch.mjs web` |
| Rebuild and open the desktop app | `node scripts/launch.mjs dev:desktop` |
| Check types and build | `node scripts/launch.mjs build` |
| Build and run tests | `node scripts/launch.mjs test` |
| Include real desktop window tests | `node scripts/launch.mjs verify` |
| Package for the local platform | `node scripts/launch.mjs package` |

The browser preview listens on the local machine. Repeat the preview command to reopen the current instance. With `--no-open`, open the full address printed in the terminal and keep it private. Windows using one data directory share a single service. You can see and stop a running task from a second window. Keep the program that started the service open.

## Organize files and the desk

Promote a folder to a theme page to see its direct, visible files and subfolders on the last tab. Each visible direct subfolder gets a workbench automatically. Nested themes keep their entrances. The pinned Overview still shows the folders and loose files. Use Placement and desks to remove an individual tab. Older themes without explicit exclusions show these tabs on first open. Existing Drafts folders stay usable. Noven adds no extra folder for display.

A local project lists the current folder before completing its inventory. Files in that first view can open immediately. An entry missing from a partial listing does not establish deletion. Returning to a cached folder rechecks its contents. Ordinary project pages center content when it fits and scroll from the top when it overflows.

- Double-click a folder to open its desk. Drag stickers to place them and pull a corner to resize. Use the back arrow to go up a level. Option-click twice (Alt-double-click on Windows) to preview. Folders with a tab share that workbench’s layout.
- The tree keeps the original names. Selecting a sticker highlights its source. In Chinese, you can search for a common name such as `assets` or its description on the desk.
- Drop a sticker back onto its own row or empty tree space to stow it when available. Shortcuts locate the original. A “Move to” target folder in the tree moves the real file and offers Undo.
- Drag a tree entry onto empty space or a workbench tab. “Show in” changes its presentation and keeps the original in the tree. Drop it into a folder, theme card or open drawer when “Move to” appears to relocate the original. Use Undo in the notification if needed.
- Drag an entry into chat to attach a reference. The local assistant keeps the workbench you were on when you started writing or attached a reference. Removing the selected file leaves that workbench pinned. You can remove its pin separately.
- Press F2 on a selected sticker or edit its display label from the menu. Rename the original in the tree.
- In the native collaboration build, ask “Which page am I looking at?” The assistant receives the page and visible area at send time, the current layout, and a count of stowed stickers. The pointer lands on the page title and the page edge lights up briefly. Replies can still appear beside the original selection. The assistant can request stowed sticker IDs or list a specific folder on the first read. Inspecting a page never opens a file or runs a program.
- A complete theme is returned once. Only inspected stickers may change. If a preview, rename, or move would affect an unread sticker, the entire layout stays unchanged. A cancelled read grants no additional access. A new link uses its original’s display name. Inspect the link before changing their shared name.
- Ask the assistant to illustrate a row of stickers and explain what each one opens. It selects built-in artwork and writes a short caption. The desk lays them out without running scripts or changing what opens. Originals and shortcuts share the same face. Use **Sticker appearance → Restore original face** to remove it. In the native collaboration build, undo the whole batch from the desk.
- In the native collaboration build, ask the assistant to move a sticker, enlarge it and give it a map illustration. The paper lifts, its neighbors make room, and the new face is revealed. A small clock means saving is pending. You can keep writing on another page of the same project. Grab a sticker to take over immediately. An arrangement that has not been written stops. A saved change stays undoable even when its confirmation arrives late. If you also move the sticker, undo once for your move and again for the assistant’s change. The assistant's pointer stays on visible objects without using your mouse. Use **Compare** to see an edit to the original.
- When a new file appears and layout saving fails, the curved arrow retries the layout save. The download icon keeps a copy of the layout. Discarding unsaved changes requires a separate confirmation.

## Develop Noven in Noven

In the native collaboration build, the white bird toggles the sidebar. The label beside it shows the current mode. Select **Create** to switch to **Agent**. Conversations are grouped by project on the left, the conversation moves to the center and the canvas moves to the right. Select the label again to restore the file tree, work and side conversation. Both views share drafts, work and progress. In a narrow window, choose **Back to canvas** to see the work.

The strip below the work shows current progress. Collapse the conversation to send a message or see a reply there. If the composer folds as you send, the mint pointer leaves the original send button and lands beside the folded composer. It splits for simultaneous actions by one assistant. Invited assistants leave the composer with distinct names and colors and return independently. While the original project stays open, work continues there when you switch conversations or projects. When you return, you can undo the change as soon as it appears. Taking over, stopping or revoking permission prevents a pending placement from being saved.

The work strip and pointer reflect reported actions in the current conversation. Click the canvas to browse independently while the assistant continues. Select the strip to follow again or inspect earlier passages, sources and command results. Before a pointer moves to an earlier edit or read, the tree checks the file against the recorded identity. When an older read lacks an identity, the file's change time must predate that read. When a file disappears or is replaced, the pointer leaves that copy and continues following the assistant. A new file at the same path needs evidence from a later operation. See [Following work](../native/工作与跟随.md).

When you send a message in the native collaboration build, the desk follows the assistant by default. The pointer opens folders in the project tree, opens the file and marks the verified passage. The strip displays **Thinking** when the assistant reports that state. Short edits erase and insert characters in place. Longer or multiline replacements fade between versions. If the assistant finishes first, the desk finishes showing the edit and stays at the changed passage. Scroll the document to pause. Choose **Resume viewing** to continue or select the file name below to revisit a step. Leaving restores your workspace. Watching or replaying never writes the file again.

Long lines wrap to the width of the editor. The gutter numbers only the first row of each original line. Markdown documents and README files open formatted. Choose **Edit source** for the text or **Read** for the formatted view. A link to a line opens the source even when the file has a custom preview. Following opens the editor. Taking over at a line places the caret in the source. Selecting **Read** keeps the formatted view until you switch back or jump to another line. Choose **Read** or **Source** from **Follow edits** to stay on the passage while the assistant continues. Choose **Resume following** to catch up. A passage that has no visible formatted text opens at the corresponding source line.

In the canvas More menu, Recover document drafts lists this project’s unsaved files. If another application deletes the original or replaces it with a different file, open the draft and save a separate copy. Older backups without a stored project address still require their original file.

Paste many lines into source or code and undo the entire replacement in one step. The desktop window cancels a reload if it cannot confirm the draft backup. If the canvas service disconnects, copy your text first and reconnect after freeing space. If the backup remains unconfirmed, save or download the draft before closing.

Change a heading in **Read**, then edit a paragraph in **Edit source**. Undo twice to restore the paragraph first, then the heading. Saving and switching views preserve undo and redo. Undo stops at the original text, images and line endings. Closing and reopening the file starts a new history. Lists with a consistent dash, plus or asterisk retain their marker. If the editor cannot reproduce the original, switch to **Edit source** to make changes.

Drag an image by its edge to set its width as a percentage of the text column. Resizing the window, zooming or editing text keeps a 45% image at 45% and leaves images without a width setting unchanged.

The tree, the desk behind the document and the file belong to the same project folder. Closing the document takes you to its sticker. Exiting follow restores the previous desk. **Edit file** opens the current original or your draft. Even mid-animation, Noven checks the completed edit, waits briefly for the current text and places the caret only if the line still matches. Clicking, typing or scrolling cancels this move. If Noven cannot verify the original, it labels the activity record separately.

In the desktop app, click a project file link in the conversation or choose **Open file** to reveal it in the tree and open the original on the canvas beside the chat. Right-click the link and choose **Locate on canvas** to select its sticker without opening the file. When the sticker is hidden, Noven selects the original in the tree and keeps the current document open. For links to a line and column, Noven reads the file before marking the text. Clicking or scrolling while it loads cancels the jump. Opening the current file from the list of edits locates the change only if the text still matches. Saved changes are marked in the text. Select the line number above to return to the change. Only pending edits show a preview above the document.

Click an animation, image, audio clip or video from the chat’s temporary folder to preview it on the canvas. You can also click an image thumbnail. The tree shows the file under **This conversation**. Closing the preview returns you to the previous view with your chat draft intact. Noven keeps the file in the conversation without copying it into your project.

In the desktop app, right-click a local page, video or image in the tree or an attached sticker on the desk and select **Open in live preview**. Give the window to the current conversation to let its assistant control it through the live preview tool. You can take back that window independently or compare the picture the assistant received. See [how live windows work](../native/工作与跟随.md#一起运行作品).

Open a trusted source folder from the sidebar project menu. Choose **Arrange desk** on the project or theme page to bring launchers and guides forward. Locked stickers stay put. **Undo arrangement** restores the layout. Neither action moves files on disk.

Recognized entries such as `Start.command` and `package.json` become action stickers. Select a command, check its folder and contents, then confirm. Stop the task, see its output or open a verified local preview from the same sticker. **Edit original** opens the actual file, including the target of a linked sticker in a theme. Close the editor to continue on the same desk.

Choose **Engineering** at the bottom left. Any folder can use a terminal. On macOS, commands launched from the desktop search the inherited path first, then the current user’s `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`. To create worktrees, install Git and open the root of a repository with at least one commit.

1. Choose **New worktree**, review the starting commit and name a new branch. Noven creates a sibling checkout with the same sparse selection. Uncommitted work stays in the original folder. Both checkouts share branches and Git history.
2. Select the copy and verify its working folder. **Open as project** lets you browse its source on the desk. To have an assistant edit the copy, start a writable session in the original project. Ask it to list available copies and commands, then describe the file and effect you want.
3. Choose **Build & preview** for a Noven copy. The first run may install dependencies. The preview has separate app data and a local port. Use **Select an element** and click the small dot on the lamp. Back in the original project, **Show assistant** adds the source location to the draft selected at the time of the click, even if you switch chats while the source is being checked. You decide when to send it.
4. Styles update automatically. Choose **View update** after a successful interface rebuild. Restart for backend changes. **Compare with start** opens the interface from launch using the same preview data. Stop the preview and run tests. In **Changes**, open **Review changes**, inspect each file and select what to apply to the original. Open **History** to review what an undo would restore. The copy stays intact.
5. Closing the panel leaves tasks running. Return to their project to stop, rerun or review the exit code. Each project supports eight concurrent terminals. The service retains up to 32 records and the last 64 Ki UTF-16 code units of output per run in memory. Restarting never restores transcripts or replays commands.
6. **Remove worktree** only removes an unchanged, clean checkout created here and keeps its branch. Active tasks, unconfirmed exits, locks, project registrations and local files block removal. This includes ignored dependencies and build output. Check what you can regenerate before cleaning up.

**Permissions**. The foreground assistant in a writable conversation can inspect the project and its copies. Creating a copy, editing its source, launching a task and stopping one each require approval. The engineering tool offers recognized commands only. It cannot type into the terminal or apply an edit to the original. The assistant can read the last 4096 characters from its own session’s tasks. Typing into a terminal ends that access for the task. Commands and shells run with your local account permissions and can access files outside the project. Only run trusted code. Stopping a task checks identifiable descendants. On macOS and Linux the grace period for each command starts when it receives a stop request. A daemon that detaches and changes folder or clears its marker may need separate cleanup.

### Develop and recover changes across files

The foreground assistant can find literal references, read source ranges and request individual edits in a copy. It can create files, replace a unique fragment, move files and put files in the project trash. Ask it to run the project tests, read the failure, revise and rerun. Each write needs separate approval. Source operations exclude hidden paths, dependencies, ignored untracked files and links.

For a single edit you can also apply the change directly beside its diff. Changing the batch selection triggers a fresh review. A review covers at most 100 paths, ordinary text files up to 256 KiB each and up to 4,000 lines per preview. Resolve conflicts, binary files, staged changes and incomplete previews or select a smaller set. The review shows up to 32 check results. For identical contents only a passing rerun of the failed command clears the failure, even after an interrupted retry or many unrelated builds. A test of the full copy cannot certify a subset. A missing result does not establish success.

Applying changes keeps the copy and leaves staging, commits and pushes to you. After interruption, check the record and review the actual files before reverting some or all of the changes. Undo successive edits and moves that reuse an earlier name in reverse order. Keep the base commit, originals and trash contents. Local data retains file identities, check results and any earlier uncommitted text needed to undo another round. Check records exclude terminal output.

Choose **Activity** in Engineering to see assistant actions, launcher runs and adoption results for the project. For a single local conversation, choose **Engineering in this chat** in Chat options. An action keeps one row from approval to completion. Each project retains only its latest 300 state changes since launch. Receipts omit session identifiers, file contents, search terms and command output. Check the terminal for manually entered commands. Adoption history still lists adopted files after a restart.

Build the app and prepare a local browser. Run `node tests/project-desk-web.mjs` for stickers and layout, `node tests/engineering-web.mjs` for copies and transfers, and `node tests/self-hosting-web.mjs` for self-hosting. The last check runs Noven in a temporary repository, selects the lamp, approves a controlled assistant edit, previews and tests the result, applies it and undoes it. It does not use a paid model or merge changes into the development branch. Run `node tests/self-hosting-web.mjs --committed` to test the current local commit without uncommitted files.

To observe a private local Playwright test, call `observeWebPage(page)` from [the optional observer](scripts/observe-run.mjs) when the test creates a Chromium page with a defined viewport. Use it only for disposable pages on a loopback HTTP server that contain no private or external content. The viewer receives painted frames from a separate session. It never sets the viewport or requests a screenshot crop. The test does not wait for a viewer. A short run may finish before every action becomes visible.

## Find your work and conversations

Open a project and choose Assistant at the top left. Click the conversation title to switch chats or use Chat options beside the title to start one. Find in chat searches loaded messages. Scroll up to read without jumping to new messages.

Use Chat options to rearrange the same conversation. In Side by side, drag the divider to resize or double-click to reset. In a narrow window, press Escape or open a manuscript to give it the space. The chat returns beside it as soon as both fit. This also works when leaving Focus chat. Choose Float on canvas to drag the header, resize from a corner or click the minus sign to minimize. If you minimize it yourself, it stays a sticker until you open it. Changing the layout leaves your draft unsent. The sticker belongs to the current window and creates no project file.

Click the pin under a complete reply to keep it visible on the left or above the conversation in narrow views. Use the quotation marks in the comparison to put the selected passage in the composer. With no selection the whole reply is quoted. Closing the comparison keeps the original reply.

Click the folder below the composer to see the working directory. Check the current permission beside the assistant’s name. Current model and Last model appear only when the assistant reports a name. The last model describes the previous answer. Change models in the assistant’s own application.

On a Mac, choose **Resume in Orca** to continue the original chat. Chats from this folder appear first. Select Other workspaces to find a different folder. A missing folder is marked “Not provided”. Check the original folder and assistant before selecting **Link and open**. The original assistant keeps its working directory and permissions. Click the folder below the input to check them. File references add only paths or URLs to the message. Approvals and full history remain in Orca. Orca returns at most 100 recent entries including tool events. Unlinking removes only this project’s shortcut. If the original chat changes assistants in the same workspace and folder, you can still read it. Choose the new assistant or select a same-title conversation by time and excerpt. Each conversation keeps its own draft. Switching never sends a message.

Type `@` to reference a project file or folder. In an empty composer, Up recalls a previous prompt and Down steps forward. Shift+Enter continues a list. Enter inside a code block inserts a line break. Use the right-hand ticks to jump between visible prompts.

Press Enter to send and Shift+Enter for a new line. While the original assistant is busy, Enter queues a message. Choose Steer to add it to the current turn. If the host reports completion first, Noven keeps checking for the full reply to that message. The reminder stays visible for unfinished, failed, cancelled or truncated replies. When “Full reply not yet verified” appears, refresh or check the original chat. If you queue identical messages, only an explicit refusal from the original app changes the position of later copies. Recover message puts the text back in the composer. In a long chat, Noven checks that the records before and after your message line up. If missing, shortened or repeated passages prevent a reliable match, the reminder stays visible. Noven never resends automatically.

Projects linked to the same original chat share the order used to match replies. If you send “Continue” from both projects, the first reply leaves the second project waiting. If the two messages are adjacent and only one answer appears, both reminders stay visible. Messages can share an answer only when you explicitly choose Steer and Noven can verify the same successful turn. Each project keeps its own drafts, references, edit permissions and action prompts.

The desktop app remembers the open chat and unsent text for the project. Select references and edit permissions again. When a local assistant requests changes, follow the approval prompt back to that conversation and accept or decline each action.

The default macOS data directory is `~/Library/Application Support/Noven`. Set `NOVEN_DATA_ROOT` to select another directory. The development repository's preview shortcut defaults to `noven/.development` in that checkout. For an earlier installation select the parent directory of `library`, `projects` and the former `harness`.

- Attached projects keep their original locations. Noven maintains the index in `library/projects.json` and manages the layout of folders and stickers.
- Conversations live in `library/conversations` and connected programs in `library/agents.json`. Removing a connection preserves the installed program, projects and conversations.
- The first launch reads the previous indexes and imports visible messages and verified attachments while preserving archived, pinned and detached records. Noven deduplicates content in `library/attachments`. Click a previous attachment to preview an image or save the original. Keep the old data through the transfer. Old permissions, queued instructions and drafts never run automatically. If previous records are unavailable, keep working and restart after repairing them.

## Connect an assistant

Open Settings and select Assistants. Connect an installed program or import a description file for a custom assistant. Only connect sources you trust. Programs run as your local account. Configure models, credentials and billing with each assistant.

Install DSH or Pi separately. Noven sends each program the current request and conversation context over standard input and reads its reply from standard output. The [DSH profile](assets/agents/dsh.yml) connects through the Model Context Protocol (MCP). The [Pi extension](assets/agents/pi.mjs) registers the [same workspace tools](assets/novex-card-mcp/src/tools.mjs) for this turn.

Both assistants can inspect the current project, read text, see the canvas and delegate work. To change a manuscript, organize files, create a theme or adjust the canvas, turn on **Request edits** before sending. Review each request and choose **Allow once** or **Decline**. Noven checks the original again before saving. A worker can only submit documents within the assignment. Stopping the task revokes access. Each new message starts read-only.

After installing the programs locally, use these commands to manage connections. Append an absolute executable path to an install command if necessary.

```sh
node scripts/launch.mjs agent install dsh
node scripts/launch.mjs agent install pi
node scripts/launch.mjs agent list
node scripts/launch.mjs agent disable dsh
node scripts/launch.mjs agent enable dsh
node scripts/launch.mjs agent remove dsh
```

For a custom text assistant, save this example as `writer.json` and replace the path with the installed executable. Select that file in Settings or run `node scripts/launch.mjs agent install ./writer.json`.

```json
{
  "id": "writer",
  "title": "写作助手",
  "command": "/absolute/path/to/writer",
  "kind": "text",
  "args": [],
  "env": []
}
```

Use a distinct `id`, a display `title`, an absolute `command` and startup `args`. List only environment variable names in `env`. Store secrets in the program's credential manager.

Set `kind` to `text` for text input and output. Programs using `noven` also receive the location of a temporary tool grant for the current turn. See the [test worker](tests/worker.mjs). Noven checks project identity, permission and file version for writes through its document tools. The operating system controls the program's own permissions.

For [integration tests](tests/installed-tools.test.mjs), set `NOVEN_TEST_DSH` and `NOVEN_TEST_PI` to absolute paths of trusted local programs before running `node scripts/launch.mjs test`. Each path enables its own tests. Both enable delegation in either direction. These tests use temporary projects and a scripted local model endpoint.

## Check the interface

Run `npm run showroom` here to open the design showroom or `npm run showroom:build` to build an offline copy. Run `npm run test:ui` to rebuild, check shared controls and exercise temporary projects and desktop windows. See [Interface checks](中央界面验收.md) for prerequisites and sources.

If the native desktop source and dependencies are available, run these commands here. The first builds the app. The second opens a hidden test window where an offline assistant searches two source copies in separate folders, reads the code, replaces two characters and checks the result. The test closes the chat, replays the work, scrolls to pause and resumes. Add `--extended` to check taking over, a long pause, a narrow window, a later edit to the file and switching between two projects with the same file path. Run separately with `--multiline` to check the position and transition when two lines become three. Add `--extended` to that run to see a blank line appear separately, with the insertion point fading in. With FFmpeg installed, run separately with `--files` to check file links, image thumbnails and context menus for opening project files, locating stickers and previewing temporary media. Combine `--files --extended` to check line and column links, expanded chat, narrow windows and project switches.

```sh
node ../native/scripts/start-source.mjs --build-only
node ../native/scripts/check-isolation.mjs --source-follow
```

Add `--reading` to follow the assistant from a formatted guide into a different folder, watch an edit to a Markdown file, return to formatted text and reveal the file on its desk. Run `node tests/studio-arrange-web.mjs --paper` here to check soft wrapping, file identity, source links and editing an existing draft in the browser.

Alternatively, add `--reading --mode-swap --crew --trace-hands` to the second command to see assistants collaborate, open files and edit in both modes. Add `--window` on its own to check whole windows, points, regions, copying and recording. These tests use temporary projects and an isolated substitute for the clipboard.

Recording is off by default. To record the follow and replay steps, install FFmpeg and prefix the second command with `NOVEN_RECORD_WINDOW="$HOME/Downloads/noven-follow.mp4"`. Use an unused filename. The recording includes only the test window and omits the desktop and audio. Set `NOVEN_CAPTURE_DIR` separately to save screenshots.

## Source layout

| Area | Entry points |
|---|---|
| Application | [Desktop](src/desktop.ts), [preview](src/main.ts), [composition](src/backend/server.ts) |
| Frontend | [Studio](src/frontend/studio.tsx), [editing](src/workbench/client/), [controls](src/controls/) |
| Workspace | [Registry](src/ledger/registry.ts), [services](src/backend/workspace/), [editors and previews](src/workbench/) |
| Protocol | [Works, conversations, tasks and events](src/protocol/) |
| Intelligence | [Providers](src/intelligence/providers.ts), [conversations](src/intelligence/conversations.ts), [scheduling](src/intelligence/team.ts) |
| Previous installations | [Read-only import](src/import/) |

The [license notices](licenses/) cover code derived from DeepSeek Harness and Orca.
