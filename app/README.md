# SamSync

[Türkçe](README.tr.md)

A desktop app that sends files, folders and Git changes to many machines at **the same relative path**, compares and synchronizes targets, sends changes automatically, and rolls them back when needed. Runs on Windows, macOS and Linux (Electron + React + TypeScript).

It replaces the old PowerShell tool ([`../legacy`](../legacy/README.md)) and reads that tool's `config.json` as is.

The user interface is in Turkish, English, German and Spanish. It follows the computer's display language (Turkish, German or Spanish when the system uses one of them, English for anything else) unless one is picked under Settings → **Language**; the help content (FAQ, this README) is in Turkish and English, and the German and Spanish UI shows the English one. This README names buttons, pages and settings by the labels of the English interface, e.g. **Send**.

## Screenshots

| | |
| --- | --- |
| ![Send](../docs/screenshots/en-send.png) | ![Compare](../docs/screenshots/en-compare.png) |
| ![Git](../docs/screenshots/en-git.png) | ![Sync](../docs/screenshots/en-sync.png) |
| ![Automation](../docs/screenshots/en-automation.png) | ![Targets](../docs/screenshots/en-targets.png) |
| ![Overview](../docs/screenshots/en-overview.png) | ![History](../docs/screenshots/en-history.png) |

## Installation

`npm run dist:win` produces three files in `release/<version>/`:

| File | When to use |
| --- | --- |
| `SamSync-Setup-<version>.exe` | Recommended. Installs per user (no admin rights needed), creates Start menu and desktop shortcuts, **updates itself**. |
| `SamSync-<version>-portable.exe` | No installation, a single file. Can run from a USB stick or a share; it unpacks itself on every start and cannot update itself. |
| `SamSync-<version>-win.zip` | No installation, the unpacked app: extract it anywhere and run `SamSync.exe`; starts faster than the single file. Cannot update itself. |

The two portable forms keep their settings, history and logs in a `SamSync-data` folder next to the program, so they travel with it and are there on the next start. If that folder cannot be written (a read-only share), the per-user folder of the installed app is used.

**Checking a download.** Every release has a `SHA256SUMS.txt` with the SHA-256 of each file: `Get-FileHash SamSync-Setup-<version>.exe` on Windows, `shasum -a 256 -c SHA256SUMS.txt` on macOS and Linux. `npm run winget` writes the [winget](https://learn.microsoft.com/windows/package-manager/) manifests of a published version (`packaging/winget/<version>/`, identifier `SametKurumahmut.SamSync`), to be proposed to `microsoft/winget-pkgs`.

macOS (`.dmg`) and Linux (`.AppImage`) packages have to be built on their own operating systems; GitHub Actions builds all three (see *Publishing a release* below).

## First start

Without a configuration, the welcome screen offers four ways in:

- **Setup wizard** — three steps: this machine (name, the address the others reach it at, the folder it sends from, its share root), the machines found on the network (every address of this computer's subnets is tried on file sharing, port 445, and SSH, port 22; their names, on Windows their shares, and the ones already configured are shown; tick the targets), then a look at the list before it is saved as the configuration.
- **Use an existing config.json** — the shared file on a network share, or the old tool's `legacy/config.json`. The app writes its changes to that file and keeps the old tool's fields (`version`, `menuTitle`, `notepadPlusPlusShortcuts`…), so the PowerShell tool keeps working with the same file.
- **Import a copy** — copies the machines into this computer's own configuration.
- **Add by hand** — add the machines one by one on the **Targets** page. **Scan the network** there finds the machines that answer and opens the editor filled in for the one you pick.

The app recognises the machine it runs on with the same rules as the old tool: the `SAMSYNC_NODE_ID` environment variable, the IP address, the computer name (`address` / `localNames`, as the bare name or, on a domain, as `<name>.<USERDNSDOMAIN>`), and, when several nodes match, the one whose local root exists here. The machine can also be pinned by hand on the Targets page.

Node ids and group names may only contain letters, digits, dots, underscores and hyphens (`Lab-A`, no spaces), because they are used as machine ids and `group:<name>` on command lines and in the menus. As with the old tool, a config that breaks this rule is not loaded.

## Pages

### Overview
The first page (Ctrl 1): tiles for the machines (reachable / total, who is down), today's volume with a 14-day sparkline, the week's failed sends, the automation, the inventory and, when there is one, the relay and a pending update; below them the recent sends, the quick sends, the watches and the scheduled jobs. The **network view** draws this computer on the left and the groups on the right: a line to each group coloured by how many of its machines answer, the relay marked with dashed lines to the machines it distributes to. Click a machine to pick it as a send target, drag it into another group to move it there.

### Send
Drag files/folders onto the window, pick them, or paste a path; then choose targets (groups, search, reachability dots, profiles, "failed in the last run"). **Review and send** shows, file by file, what will happen on each target:

| Sign | Meaning |
| --- | --- |
| `+` | not on the target yet, new |
| `~` | will be updated |
| `!` | the file on the target is **newer** (written in *Overwrite* mode, skipped in *Newer only* mode) |
| `−` | extra on the target (deleted only in *Mirror* mode) / deleted in Git |

While the review is prepared, its window shows what each machine is doing: checking access, listing the folders on the target, how many files have been compared, and how much content was read for a comparison by content.

Under the plan, next to the operation count, it says **about …**: how long the send should take, from the speed of the last real sends to the same machines (their byte rate and their time per file, the number of parallel targets, and a staged send's stages one after the other). Each machine in the list shows its own estimate, so the slow one stands out. A machine never sent to uses the speed of the others; with no history there is no estimate.

The button next to the plan's close button opens it over the **full screen** and back (it is kept for the next plan). In its file list the border between **Relative path** and **Status** can be dragged to give the paths more or less room; the arrow keys move it too once it has the focus, a double click puts it back, and the width is kept.

The plan lists the machines under their group. The box in front of a machine, or of a group, takes it out of this send and puts it back: a machine taken out stays in the list, greyed, and is left out of the counts, the estimate, a staged send and **Send later…**. A relay taken out takes the machines behind it along (it sends from its own disk), and a machine behind it brings its relay back. **Close all** folds every folder of the file list (the next plans open folded too, until **Open all**); Alt+click opens or closes a folder with everything below it.

**Sources outside the local roots.** A file or folder that is not below any local root of this machine shows an *outside roots* badge. By default its own folder stands for the target root: a folder's content goes straight into the target root, and a file goes there by its name. The list under the source picks another place: any folder above it can stand for the target root instead, and the last entry keeps the full path with the drive letter as a folder, as the old tool did. **Make local root** adds the chosen folder to this machine's local roots, so everything below it maps on its own from then on. The choice is kept by the tab, a quick send, a watch and **Resend** in the history. Settings › Copy › *Send sources outside the roots with their full path* makes the old way the default again. When every source lies outside this machine's local roots (a release on another disk, say), **this machine** can be a target too: the files go straight to its first local root on its own disk instead of over its share, and the target list and the review show that root with a *this machine* badge.

**Where each source goes.** The line under every source is a list of places on the targets: its path by the local root (the default, marked as such), any folder above it standing for the target root, the full path, or **Type another path…** for a path below the target root such as `Contents`. Picking the default again drops the choice.

**Sources that overlap.** Two folders that go to the same place are merged; a file both hold comes from the one listed first, and the review says how many there were. A source that lands inside another one's place takes that part of the targets over: with `Release` going to the root and `D:\content\Contents` going to `Contents`, the targets' `Contents` comes only from the second, and the first neither compares, writes nor deletes there, so a mirror deletes in `Contents` only what the second lacks. A source that lies inside another sent folder on disk (`Release` and `Release\Data`) is simply part of it. The line under a folder says what it leaves to others ("without Contents/: another source takes that part") or whom it is merged with.

**The source list.** A click picks a source, Ctrl adds one, Shift a range and Ctrl+A all; the bar above then turns the picked sources on or off or removes them (Delete removes them too). The checkbox in front of a source turns it off without removing it: it stays in the list but is not sent, compared, packed or watched. A right click offers **Show in Explorer**, **Copy path**, turning on or off and **Remove from list**, and the bottom of the list picks more files or folders or takes a pasted path. While a big folder is being counted its row says so, and its × takes it off the list right away. **Refresh** at the top reads every source again (a disk plugged back in, folders that changed); a row's refresh button (on hover), **Read again** in its right-click menu and **Read again** for the picked rows read only those, and the warning about sources not found has a **Read again** button too. A disk or share that does not answer shows as not found after 15 seconds instead of holding up the list. In the target list a right click opens the folder a send lands in on that machine (its share, or this machine's own root), copies that path or selects only that machine; a cut-off path shows in full on hover.

After a run the target root also holds `samsync-manifest.json`: everything below each sent folder (name, size, time) as SamSync left it. The next plan starts from it instead of walking the folder over the network — after checking the root's listing and a sample of 24 files against the target; one mismatch (a release copied from a disk, say) and the folder is walked as before. A manifest older than Settings → Copy → *Trust the manifest (days)* (7 days by default; 0 walks every time) is ignored; the review shows a "from manifest" badge with **Full scan** next to it, the option **Scan targets in full** does the same for one send, and the Compare page always looks for itself. While a run writes to a machine it leaves `samsync-lock.json` at the root (computer, user, label, start time); a fresh lock of someone else shows on that machine in the review as "X is writing" with a warning, and the run's log says so too (the send still goes ahead). Locks older than 30 minutes are ignored. The list is a **folder tree** by default (each folder row carries its branch's counts and size, single-child chains show as one row, the first level opens by itself; a folder's checkbox takes the whole branch) or a flat list, as you prefer. Any row can be unticked, `⇄` opens the line diff between source and target, and **Apply selection to all targets** copies the choices made for one target to the others. **Watch** puts the chosen sources under watch (see *Automation*).

Options: mode (Overwrite / Newer only / Mirror), comparison (date+size / content / size), **Back up** (old versions are moved into the backup folder on the target under a `<timestamp>` folder), verification (the review reads the content on the targets, so broken copies are sent again, and the hash of every written file is checked), excluded file/folder patterns, number of parallel targets, dry run, notification when done, post-copy command, and **Undo a machine on failure** (all or nothing: a machine where the send fails partway is put back as it was before the send, from the backup this option turns on; a machine that was never reached has nothing to put back, and the machines a relay sends on to are not put back from here), and **Stage, then switch at once** (the files are first written next to their places under temporary names; once all of them are there and none of the files to be replaced is held open, they all go in together, so a program never sees half a release; when one file does not arrive, the live folder is left as it was — the switch takes seconds where the copy took minutes, and a machine running SamSync does it on its own disk), and **After the send** (restart or shut down the machines that got it, a minute later, where their SamSync allows it).

**Files for single machines.** Settings › Copy › *Machine folder* names a folder (say `_machines`) that, at the top of a sent folder, holds files for single machines: `_machines\PC-1\app.ini` goes to PC-1 only, in place of the common `app.ini`, and `_machines\Lab-A\…` to every machine of the group Lab-A. A sub folder matches a machine by its id, its name (with or without the address part) or its address, or a group by its name; a machine's own folder comes over its group's. The machine folder itself is never sent; the review marks those files *for this machine only*, the Compare page and a mirror count them as part of what the machine gets, and a pack carries the folder as it is, so the files still land on the right machines where the pack is applied. Machines that get the send through a relay get their own files too: the relay is given the machine folder and the common versions of the files its own copy holds in its own version, in `_SamSyncRelay\stash`, sends each machine what is its own and removes the stash afterwards (or once a queued machine had it). Empty (the default): off.

**Files with machine variables.** Settings › Copy › *Files with machine variables* takes patterns written like the exclusions (`*.ini`, `config/*.json`). In a UTF-8 text file that matches, `{{machine.id}}`, `{{machine.name}}`, `{{machine.title}}` (the name without its address part), `{{machine.address}}` and `{{machine.group}}` are filled in for each machine as the file is sent, so one file serves every machine; the comparison is made with the filled-in text, and a relay fills it in for each machine behind it from the raw text it is given. A file without variables, one bigger than 4 MB or one that is not UTF-8 goes as it is. Empty (the default): off.

**Staged send.** In the review, *Staged send* sends to the machines picked there first (a relay takes its group along). When every one of them went through, and its health check if any said yes, the others follow: by themselves, or after **Send to the others** in the run window. When one of them failed, the send stops there; **Send to the others anyway** and **Cancel** stay in the run window. Each stage is a run of its own in the history ("(stage 1)", "(stage 2)").

**Send later.** **Send later…** in the review sets the send for a date and time of its own; it can also wake the machines that are off five minutes before. At that time the sources are compared again and every difference is sent (rows unticked in the review do not count). The sends waiting so show on the Automation page, where they can be cancelled; this computer must be on with SamSync running then, and a time missed runs when SamSync starts.

**Still being written.** The review warns when a source file changed in the last 10 seconds: a build or an export may still be writing it, and a half-written file would go out.

**What the filters leave out.** Send › Filters › **What do they leave out?** walks the sources with the current filters and lists every file and folder left out, with the pattern that did it (the send's own, the folder's `.samsyncignore`, or SamSync's own files).

**Retry failed machines.** With Settings › Copy › *Retry failed machines (min)* set (0, off, by default), the machines a send failed or partly failed on get it again by themselves that many minutes later, at most *Most retries* times (3 unless set). Each retry is a scheduled send named "(retry 1/3)" on the Automation page, where it can be cancelled; it compares the sources again at its time. Dry runs, cancelled runs and machines already waiting to be back are not retried.

**Send queue.** With Settings › Copy › *Sends to the same machines go one after the other* (off by default), a send that starts while another one writes to the same machines waits for it to end (the run window says so) instead of writing at the same time.

**Per-target settings** (the old wizard's *Back up* / *Newer only* / *Mirror* columns): the slider button at the end of a machine row gives that machine its own mode and backup. For example, the server of a lab can mirror with a backup while its other machines take newer files only.
- The row shows the exception as a badge, the bottom bar counts them (*own settings on N targets*), and the review shows them on each target card.
- **Select → Clear per-target settings** brings every machine back to the general options.
- They are saved with the last send, so `--to last` and *Send with last settings* use them. A profile keeps the exceptions of its own machines.

**Tabs.** The Send page has tabs, each with its own sources and targets (**+** opens one, a double click renames it). An Explorer or Notepad++ *Review and send…* opens a tab of its own, so items from the menu never mix with a list being put together by hand. A tab uses the **general** options unless **This list only** is chosen in the options card: its options then stay with that tab (a small icon marks it) and go with it when the list is saved as a quick send, while the general ones do not change. **Reset to the general options** and **Reset to the defaults** (the values in Settings › Copy) are next to that switch; a quick send or a profile opened from the command line comes up in a tab with its own options.

Writes are atomic and durable: a file is first written under a temporary name and the machine is asked to put it on its disk (flush); then it is checked against the source — its size, and its whole content hash for program files (`.dll`, `.exe`, …) and with **Verify** on, its first and last few kilobytes otherwise — and only then is it moved into place. An interrupted copy, or one whose data was lost on the way to the disk, never leaves a broken file on the target: the old file stays where it is and the copy is tried again. (Without the flush, a machine that lost power right after a send could keep a copy's name, size and date with nothing but zeros in it.) Size and date cannot tell such a file, so the review also reads the first and last few kilobytes of every program file that looks unchanged and sends it again when they do not match the source; **Verify** (Send › options, or **Verify and repair content** in the review) compares the content of every file, read anew on the target and by the relay for the machines behind it, so any broken copy is sent again. A broken old file (all zeros, or a program file without its `MZ` header) is not moved into the backup folder as a version to go back to; the log says so. When a send starts, source files written in the last seconds (a build still running) are waited for until they are left alone (Settings › Copy › *Wait for the source to settle*, 10 s); one written again meanwhile stops the send before anything is written, and a file that changed between the review and its copy fails with a clear message instead of going out with its old date. Files of 8 MB and more are written under a fixed temporary name, so a copy that broke off (cancel, a dropped link, the app closed) **continues from where it stopped** on the next send, after the tail of the partial file is checked against the source. SamSync's own temporary files (`*.samsync-tmp`) are never shown or deleted as extra files, and the ones a dropped link left behind (older than a day; a partial big file after 14 days) are removed at the end of the next send that walks that folder. Cancel stops the copy at once instead of waiting for the file. A file a program on the target holds open cannot be replaced; when it already holds exactly what would be written (copied earlier by something that kept no dates, so the time comparison keeps picking it), only its date is aligned and the item counts as done, so the next send leaves it alone. After a cancel or a failure the run panel offers **Try again**: the same sources are planned again, to every machine after a cancel (what already went through is skipped) or only to the machines that failed, with the review first. The taskbar button shows how far running sends and a review being prepared are, so the window can stay in the background. Before a send the review tries whether the files to be replaced are held open on each machine and says so in a warning on that machine, with the names. Settings › Copy › **Pre-copy command** runs on this computer before the first file goes to each target, with the same placeholders as the post-copy command; a non-zero exit skips that machine, so a scheduled task that stops the program there can run first, and the post-copy command can start it again.

**Pack files.** **Write pack** writes the sources, with the send's exclusions and ignore files applied, into one compressed `.samsync-pack` file instead of to machines — for a release that travels on a USB stick. On the receiving machine the file is added to the Send list like a folder: the plan compares its contents with the target, only what differs is written, mirror deletes extras, and the manifest is left behind as after a network send, so the next network send is fast again. When every source is a pack, **this machine** can be a target too (its own disk, directly). The source row shows a "pack" badge with the label, file count, size, who made it and when. With **Protect with a password** the pack is encrypted with AES-256 (key from the password with scrypt): neither the files nor the list of them can be read without it. On the receiving machine such a pack shows a "password-protected" badge and a **Password…** button; the password is asked once and remembered until the app closes. The installer ties `.samsync-pack` files to SamSync, so a double click brings the pack to the Send page. **Write pack** can also make an **incremental** pack: *since an earlier pack* (the one applied to the machine last) or *since what a machine holds* (its manifest; the machine has to be reachable). Files that stand there as they are travel only as a list, so the pack holds just what changed; the review on the receiving machine says when one of the expected files is missing or differs there, and those need a full pack.

### Compare
Compares the Send page's sources with the targets **without sending anything**. Each target gets a tab with its counts; the list on the left shows the new, changed, newer-on-target and extra files (with a filter and a search), and the file you pick shows its line diff on the right, as on the Git page. **Send these differences…** opens the usual review. A machine's folders are listed with the operating system's directory query, which returns every file of a folder with its size and time in one round trip; over a network share this is many times faster than asking for each file, which is what made a comparison of tens of thousands of files take minutes. Excluded folders are still skipped. Local folders keep the plain walk, which is faster on a disk.

**Machine ↔ machine** compares the same folder on two machines instead: what only one of them has, what differs and which side is newer, with the line diff of the file you pick — for machines that should be identical (A ↔ B). Nothing is written; the Sync page makes them equal.

### Git
The repository is found automatically from the local roots (or added by hand).

- **Local changes** — staged, unstaged and untracked files.
- **Commits** — click: one commit; Ctrl+click: add/remove; Shift+click: a range. Quick picks: *Last commit*, *Last 3*, *Unpushed*. Search by message or SHA, all branches.

The files of the selected commits are merged into one list; each file's diff is shown on the right. The content can come from **As on disk** (the file as it is on disk) or **As in the commit** (the file as it is in the commit). Deleted and moved files are removed from the targets too (can be turned off). Commit content is compared with the target through the git object hash, so identical files are not written again.

### Sync
For folder pairs (left: this machine or a target; right: a subfolder of any target, or a local folder):

- **Two-way** — remembers the state after the last sync; a file deleted on one side is deleted on the other, a file changed on both sides is marked as a **conflict**.
- **Mirror**, **Update**, **Custom** (you pick the action for each situation).
- Filter: include/exclude patterns, size and date limits. A **`.samsyncignore`** file at the root of either side (or of a folder sent from the Send page) adds its patterns: one per line, `#` comments, a trailing `/` for a folder. The file itself is never copied.
- Deleted or overwritten files go to the **versioning folder** (kept by count and, optionally, by age in days), to the **Recycle Bin** (local folders; elsewhere the versioning folder is used) or are deleted permanently.
- **Export… / Import…** saves a job as a `.samsync-job.json` file and brings it back, on this or another machine.
- `SamSync.exe --sync <job>` runs a job without a window (for the Windows Task Scheduler, for example): it prints a summary and exits with `0` when everything succeeded.
- **Schedule** — the job runs by itself at an interval or at set times (see *Automation*).

The comparison is shown in a grid; click a row's action to change it, double-click a row to open its line diff. When a two-way comparison finds conflicts, **Resolve n conflicts…** lists them with both sides' size and date, the reason and the line diff: per item left wins, right wins, **Keep both** or skip, and the same for all at once (the newer one wins, left, right, keep both). *Keep both* writes the other side's version next to each file as `name (sol).ext` / `name (sağ).ext` (left / right) and deletes nothing; the job then leaves that file alone until one side changes again.

### Automation
- **Live watch** — after a change it waits for a short quiet period (2 s by default) and sends only what changed. Add one with the **Watch** button on the Send page or from this page.
  - *When:* on saved files, or on **Git events** — after a commit, amend, merge or pull (optionally rebase, cherry-pick, reset) the files those commits changed are sent, as they are on disk. It reads the repository's reflog, so no Git hook is needed, and a branch switch sends nothing unless you ask for it.
  - *Where:* machines from the configuration and/or **plain folders** (local, mounted or `\\server\share`) that need no configuration: each watched folder's content goes into them with its paths inside that folder. Or, instead of sending, **run a sync job** on every change (live two-way, mirror… sync).
  - *By hand:* the send button on a watch card sends what differs between the watched paths and the targets right away, also while the watch is off; a watch that runs a sync job runs it. Only differences go, nothing is deleted on the targets.
  - *Also:* send the existing differences once when the watch starts; temporary files (`~$…`, `.tmp`, `.swp`) and `.git` are ignored; deleting on the targets is optional.
- **Scheduled sync** — sync jobs are compared every N minutes or at set times (e.g. 09:00, 18:30) and synchronized with the suggested actions; conflicts are left alone. Because the configuration is shared by all machines, each job is marked to run on **one machine only**. A time missed while the app was closed runs when it starts again.
- **Scheduled quick send** — a quick send saved on the Send page can run by itself at set times or every N minutes on this machine, without a review (nothing happens when nothing changed). The pencil on its chip edits the name, the key and the schedule; it is listed here with the scheduled jobs, with *Run now*.
- **Pause all** — stops watching and scheduling together (also from the tray menu).
- **Automation settings** (per computer):
  - retry unreachable machines — off by default: an unreachable machine misses those changes; when on, they are kept and sent again every N minutes;
  - notifications: never / on errors / on every send;
  - the most files one automatic send may carry (a branch switch seen as thousands of changed files is held back, 1000 by default, 0 = no limit);
  - whether a schedule missed while the app was closed runs at start.

Automation runs while the app is running. Under Settings → *Background and startup*, **Keep running in the system tray when closed** and **Start with Windows** (hidden in the tray) keep it running all the time. Automatic runs are recorded in the history too.

### Help
Questions and answers about the app, and a **help bot**. The bot button in the title bar (or **F1**) opens a chat: ask "how do I send", "what is a relay", "I will carry the release on a USB stick" and it answers from a bilingual FAQ of about forty entries and from this README (bundled with the app), names the entry or README section the answer came from and opens the page it talks about. It works offline — a small search with Turkish and English word stems and a synonym list. With a Claude API key under Settings › **Help bot** (kept in the operating system's encrypted store on this machine) free-form questions go to Claude with the same documents as its only knowledge; without a key, or when the call fails, the offline answer is shown. The Help page has a search box, the FAQ by topic and the matching README sections.

### Targets, Backups, History, Settings
- **Relay** — a machine of a group can be marked as its relay on its card. A send that includes the relay and other machines of its group writes to the relay only (one copy over your own, often slow, link, e.g. Wi‑Fi); SamSync running on the relay picks the job up from `_SamSyncRelay\jobs` on its share, sends the files on from its local disk over the group's own network (a machine behind it that runs SamSync gets them as one pack too, and its manifest spares the walk over the network; the relay writes the manifests of the machines behind it again after each copy, so the next send starts from them too) and writes the result, which the review, the run panel and the history show per machine as "via X". The relay's own changes travel as **one compressed pack** (`_SamSyncRelay\jobs\<id>.pack`, one member per file: zstd where SamSync there says it opens it, at level 6 for a relay and 3 for a single machine, gzip otherwise; formats that are compressed already go in as they are; on program files zstd carries about 14–20% fewer bytes than gzip with the same work or less) instead of one network copy per file, and SamSync there applies the pack to its disk (backup, in-use check and verification as usual) before sending on. The run log says where the time went: the pack line gives its seconds and speed on the network, and the relay's own copy and the distribution are timed apart. While it works the relay rewrites `_SamSyncRelay\results\<id>.progress.json` every few seconds: its own row in the run panel (and its group's count) turns done as soon as its own copy is applied, the rows of the machines behind it show how far each one is, and Settings › Copy › *Relay finish time* counts from the relay's last word, so a long distribution is not cut off while news keeps coming; a DLL shrinks to about 40%, a PDB to about 23%. A machine marked as relay takes its changes as a pack even when nothing is behind it. SamSync on the relay writes a heartbeat (`_SamSyncRelay\alive.json`) every half minute: the machine card says **relay on / relay off**, and when the heartbeat is stale or missing the plan writes to the relay and the machines behind it directly, without waiting. If a relay with a fresh heartbeat still does not pick the job up within 60 s, the pack is taken back and a separate direct send to those machines, the relay included, starts from here. A machine of the group that is off when the job comes is not a failure: the relay keeps the job in `_SamSyncRelay\pending` and delivers it once the machine answers (tried every 5 minutes, dropped after 7 days; `copy.relayQueueMinutes`, 0 turns the queue off, and `copy.relayQueueDays`). The run panel and the history mark such a machine "queued", and the relay's card lists its queue. A group machine chosen on its own is written to directly; the Compare page and `--check-only` look at every machine directly. The relay's first local root must be the folder its share points to; `copy.relayAckSeconds` and `copy.relayTimeoutMinutes` set the waits. With Settings › Copy › *When a relay is off, another machine of the group becomes the relay* (off by default), a send to a group whose relay does not run SamSync makes the first machine of the group that does the relay for that send, so the files still cross the slow link once.
- **Agent** — every machine running SamSync takes what is sent to it as one compressed pack and applies it itself, as a relay does with its own changes; Settings › **Agent** turns it off (on by default). SamSync writes its heartbeat and watches `_SamSyncRelay` under the machine's first local root (hidden on Windows, never sent along, removed again when the agent is turned off); the share must point to that root, otherwise the sender simply writes over the share as before. The machine card and the review show an **agent** badge. On the receiving machine a **command before applying** (to stop the program that holds the files; a non-zero exit leaves everything as it was) and a **command after applying** (to start it again, also after a failure) run around each pack, and a desktop notification says who sent it and how many files went through.
  - **Content comparison on the target:** when a comparison goes by content, the files of the target are not read back over the network. The sender leaves a list of the files (path, size, time) in `_SamSyncRelay\hashes` on the share; SamSync there reads them from its own disk, writes their SHA-256 hashes next to the list, and the sender compares them with the hashes of its own copies. A file whose size or time differs from the list is left for the sender to read itself. The review shows how many files were hashed there; a machine that does not take the list up within a few seconds is read over the network as before. The Compare page (machine to machine too), sync jobs and `--check-only` ask the same way; when only one side of a machine-to-machine comparison runs SamSync, only the other side is read.
  - **Block delta:** a file of 8 MB or more that is already on the agent's disk goes as the blocks that differ. The agent lists its copy's 1 MB blocks by hash, the pack carries only the changed blocks, and the agent builds the new file from those and its own blocks; it checks the whole file's SHA-256 before it replaces anything, and refuses when its copy changed meanwhile.
  - **On the card:** the heartbeat also says the SamSync version, the folder the share leads to, the last job and the last error. The card shows **agent 2.4.2** (amber with *old* when it is older than this copy), **agent stopped** when SamSync there stopped answering without saying so, and a warning sign with the last error. On the machine itself, this machine's card and Settings › Agent warn when the first local root does not exist, or when the share leads to another folder (on a relay, or where senders already wrote through the share): senders then cannot see SamSync there, and **Fix** makes the share's folder the first local root.
  - **Updates over the network:** with Settings › Agent › *Accept updates over the network* on there (off by default: anyone who can write to the share can leave a setup in it), **Update agents (n)** on the Targets page, or the arrow on a card, leaves the Windows setup of this version in `_SamSyncRelay\update` on the machine. SamSync there checks it against its SHA-512, waits until nothing runs, installs it silently and starts again on the new version; the same or an older version is not installed. The setup comes from a copy this computer kept, from the update folder, or from the release this build came from (downloaded once and checked against its `latest.yml`); when there is none, a SamSync-Setup file can be picked. The machines behind a relay that accepts updates get it from the relay over their own network, so the slow link carries it once.
  - **Programs holding files:** when a send ends with files that a program held open, the run window asks each machine which programs hold them (the Windows Restart Manager; this machine directly, the others through SamSync there) and lists them with their process ids and files. **Close and retry** closes those programs (asking them first, ending them after a few seconds) and writes the files in use again; on another machine only with Settings › Agent › *Let senders close the program holding a file* on there (off by default), and only programs that hold one of the run's files right then. The system's own programs and Explorer are never closed.
  - **Health check:** how the *command after applying* ended there (its exit code and last lines) comes back to the sender and shows as a **check** badge on the machine's row in the run window and the history; so does this computer's *post-copy command* for each machine. Settings › Agent › *A failing command after applying fails the send* (on that machine) and Settings › Copy › *A failing post-copy command fails the machine* (here) turn a non-zero exit into a failed machine: a staged send stops, and *Undo a machine on failure* puts it back. Both are off by default; then the result only shows.
  - **Live drift:** with Settings › Agent › *Watch the sent folders* on there (off by default), SamSync watches the folders sent to it and counts again, a few seconds after a change, what differs from the last send's manifest; the machine's card shows **drift n** with the paths, before anyone runs a drift check. Its own sends do not count.
  - **Busy:** about once a minute SamSync looks for programs running from inside the target folder (they hold their program files and libraries open), and for the ones named in Settings › Agent › *Other programs that make it busy*. While there are any, the machine's dot turns amber with a **busy** badge — on its card, in the target picker, in the network view and in the review; hovering names the programs, and a click lists the files they hold open in the target folder (Windows). *Report the programs using the target folder* is on by default; *Hold sends while busy* (off by default) has senders keep the send on their computer until the program closes. A machine where SamSync does not run reports nothing: its dot stays green, and hovering it says there is no busy information.
  - **Restart and shut down:** with Settings › Agent › *Let senders restart and shut this machine down* on there (off by default), the machine's card has a menu to restart it or shut it down in a minute, or to cancel that, and the send option *After the send* does the same once the send went through. The machine shows a one-minute warning on its screen.
  - SamSync has to run on the machine for all of this: Settings › *Background and startup* keeps it in the tray and starts it at sign-in. Where it does not run, sends go over the share as they always did.
- **Machine inventory** — on the Targets page, which release each machine holds: one row per sent folder, one column per machine, with the label, time and size from the manifest SamSync left there. The newest state of a folder is the reference; machines behind it are marked "behind", machines without the folder "missing", unreachable ones in red. Refreshed after every run and on demand; releases applied from a pack show here too. **Check drift** compares each machine's sent folders with that manifest: the files changed, added or removed there after the last send (a folder that went counts once), per machine and folder. SamSync on the machine looks at its own disk; other machines are walked over the share. It can also run by itself every hour, every 6 hours or once a day (off by default); what it finds goes to the desktop and, when a channel is set, to the team's channel.
- **Targets** — machine cards with reachability (refreshed every 45 s), the last send's pace and time, a **speed test** (3 MB written, read back and removed: write/read MB/s and latency) and, on a relay, whether SamSync runs there; this machine's card shows its own relay state (jobs taken, last one). Adding and editing machines; **Edit as JSON…** opens the whole configuration file as text, checks it as you type (line and column of a mistake) and again as a configuration on save, writes it exactly as typed (the old tool's fields stay), loads another file into the editor for review and exports a copy. Connection types: Windows share (SMB, `\\address\networkRoot`), folder / mounted drive, **SFTP** (key, agent, or a password kept in the operating system's encrypted store). A reachable machine also shows the free space on its disk, in the target list too: red below Settings › Copy › *Free space limit (GB)* (2 unless set, 0 turns it off), and the review warns when a send would leave less than that. A machine that is away shows when it last answered (*last seen 3 hours ago*) on its card and in the target picker; SamSync keeps this across restarts. Hovering a machine's name shows its name, address, id and group; a click on its path opens it in Explorer, and a right click offers that and copying the path. The same goes for the paths on the Automation cards, and a watch's target line lists every machine on hover. When the last send to a machine was named as a release point, its last-send line shows the name. A machine that is off shows **Wake up** once its MAC address is known (learned while it was on, from SamSync's heartbeat or this computer's ARP table, or typed into the machine editor), and a group with several such machines **Wake the ones that are off**; the Wake-on-LAN packet goes out on every network of this computer, and the machine's network card must have Wake-on-LAN turned on. A machine can carry **tags** of its own besides its group (`projector`, `audio`): the card shows them, the *Select* menu of the target picker picks every machine with one, and `tag:<name>` does the same in profiles and on the command line. **Distribute from here** on the card of a machine running SamSync has that machine send folders of its own disk (from its manifest) to the machines picked, over its own network, with the mode picked; nothing crosses this computer's link, and the run shows each machine as a relay's would. The **history** button on a card lists every run that reached the machine, day by day, with how it went there, its release points and checks; a row opens the run in History. **Select** in the page header puts a box on each card (and one per group for the whole group); the bar at the bottom then wakes, restarts or shuts down (where the machine allows it), updates the agents of, enables, disables, tags, untags or moves to another group every machine ticked. **Export as CSV…** and **Import from CSV…** on the configuration card write the machine list as a spreadsheet file and read it back. The columns are `id;name;group;address;transport;networkRoot;path;localRoots;tags;mac;relay;enabled`, with lists joined by `|`; a file with commas is read too. The import shows the new and changed machines before anything is saved, and the machines the file does not name stay as they are. The **Status** menu beside the search shows only the machines that are unreachable, busy, whose last send failed, turned off, or without SamSync.
- **Backups** — finds an item's backups on the targets and writes a chosen version back (backing up the current state first). Older backup folders at a target root are searched too (see below); their versions show the folder name.
- **History** — the last 300 runs: result per target, errors, log, CSV report, *Resend* / *Resend to failed*. A strip at the top shows the last 30 days: sends, data and average pace, failures, a bar per day (red when a send failed; click one to list that day) and the machines that received the most. **Restore** brings the files a send replaced or deleted back from that run's backups and removes the files it created — only for sends made with backups on. A run's log goes to `history/<id>.log` as it runs. While a run goes on, **Pause** holds it between files (a copy in flight stops mid-file) until **Resume**; for a machine running SamSync both Pause and Cancel also reach the pack on its way and, once SamSync there took the job, its own work (a relay stops its fan-out and says what it did by then), the × on a target's row drops that machine from the run while the others go on, and the panel draws the last minute of throughput (now, peak, average, a stall), per-group chips ("Lab-A 3/5"), and the Windows taskbar button fills with the progress and blinks when a send finishes in the background. **Release point…** names a run; the badge then shows on it, and **Go back to this point…** undoes, from the backups, every later send to those machines, newest first (a send made without a backup is skipped and named). **File trace** finds which send took a file to which machine, newest first. A file that a program on a machine holds open can be tried once more at the end of the run (Settings › General › *Try the files in use once more at the end of a run*, off by default); after a run with such failures, **Retry the files in use** in the run panel writes just those files to the same machines again, without a review. In a narrow window the run's buttons wrap under its title and the list sits above the run. **Show diff…** on a release point lists what changed on its machines after it, up to another release point or the latest send: every file added, changed or removed, by its net change (one written and removed again within the span does not show), with the machines and sends; **Save as CSV** and **Save as HTML** write it to the reports folder. A failed machine shows the likely cause of its error and what to do (no permission to write, disk full, file in use, the link dropped, path too long, machine unreachable…), and the Errors tab counts the causes above the list. The log and the errors can be searched. **Add note** writes a note on a run (why it went, what to watch); it shows under the title and in the list, and the search finds it. **HTML** saves the run as one page with its machines, errors and their likely causes, to share or print. In the run window and in a run here, each machine shows its group in front of its name. A run's machine rows show how much each one got and at what speed; while a long send runs, the panel shows the time left and when it should be done by the clock. A machine's history (the clock button on its card in Targets) shows the speed of each send too. In the run panel a group's chip narrows the log to that group's machines (with one group, so does the strip around it), a machine's row to that machine (with the relay it came through), and Ctrl adds another; the chip in the log's header, or the same click again, shows all of it. **Open plan** in the run panel shows the plan the send was started from, read only, while it runs: each row says whether it was written, failed or is still waiting, and each machine how far it is. The error count at the top and on a machine's row shows those errors in the log; for the machines behind a relay the relay sends the failed files and why (with this version on the relay).
- **Notifications** — the bell in the title bar lists what happened while nobody was looking: finished sends (the failed ones stay unread), machines that went away or came back, a new version, a watch that stopped, a scheduled job that failed. A click opens the page that explains it (the run in History); the last 100 are kept. What a relay or an agent does for a send (applying the pack, passing it on) is not told to the channel on its own: the sender tells it once, when the whole send is done, with every machine in it; a delivery a relay makes later from its queue is told by the relay. The message ends with who sent it, the way `whoami` writes it (`DOMAIN\user`, and the computer when the account is not a local one). **Sound when done** (Settings › General): two rising notes when a send went through, a low warning when something failed; every time, only on failures, or off. Dry runs and cancels stay silent. On Windows a desktop toast appears only for the installed app (its Start Menu shortcut carries the app id) and not while a full-screen program or focus assist holds notifications back; the log says when one could not be shown.
- **Settings** — **Search settings** at the top (Ctrl F) keeps the cards that hold the text, marks it in them and hides the rest; the command palette goes to a card by its name, and the help's answers about a setting open its card. Language (Match system, or Turkish, English, German or Spanish, each listed by its own name; following the system by default), theme (Dark / Light / Match system; dark by default), accent colour, density; copy defaults (retries, parallelism, **bandwidth limit per target** — the equivalent of the old tool's `/IPG` —, backup folder name); configuration file; right-click menus (Explorer, Notepad++); background and startup; updates (with a link to the release notes); **Create a diagnostics folder…** (the logs, the configuration, the settings and a summary, no passwords, to share when describing a problem); **Notifications** (a webhook URL that gets a JSON POST and/or a Telegram bot and chat that get a message when a run ends — always on failure, optionally on success — with where it went (a group that got it on every machine by its name and count, part of a group with its machines, a machine of no group by its name) and the failed machines and why; each channel has its own on/off switch that keeps its address; **Which runs report** picks Send, Git, Sync, Automation and Undo (Send alone by default), and Send › Options › **Notify the team** switches a single send or list off, for your own folders say; a test button; and a **weekly summary**, off by default: every Monday at 09:00, or at the first start after it, one message with the last seven days' sends and how they ended, the data sent, the machines that failed most, the ones away now and the machines with drift; **Send the summary now** sends it at once); **UI scale** (70–175%, also Ctrl + / Ctrl − / Ctrl 0); **What's new in this version** (the changelog section of the version that just started, shown once after an update). The window's size, position and maximized state come back on the next start. If the window ever hits an error it shows the error with *Reload*, a diagnostics folder and a copy button instead of going blank. **Send to an unreachable machine once it is back** (Settings › General, off by default): a send to a machine that is off waits on this computer, which looks for the machine every minute and, once it answers, sends the sources as they are then; the Targets page lists what waits, with a button to drop it, and a machine that stays away for 7 days is given up on. SamSync must be running. The settings cards are laid out in columns that end close to each other, the shorter cards on top. Settings › Notifications › *Notify when a send starts too* (off by default) tells the channel what goes, where and by whom when a send starts; a cancelled send is not told to the channel. Settings › Copy › *Bandwidth limit hours* (for example 08:00-18:00; empty = always) applies the bandwidth limit only to sends that start in those hours.

**Keyboard:** Ctrl K command palette (type a machine’s name to go to it on the Targets page), Ctrl / the list of every shortcut, Ctrl , Settings, Ctrl F on Settings its search, Ctrl 1…9 the pages (Overview is 1), Ctrl Enter reviews on the Send page and sends from the review (Shift for a dry run), Esc closes what is open.

The backup folder is `_SamSyncYedek` under each target root by default; its name can be changed in Settings → Copy.

**Older backup folders** — the old tool kept its backups in a `_…Yedek` folder of its own at the target root. SamSync treats a folder as a backup folder when it sits at the root of a target (or of a local root), its name starts with `_`, and it holds nothing but `yyyyMMdd-HHmmss` folders. Such a folder:
- is neither deleted nor written into by a mirror send or a mirror sync of the whole root (the review says so), and is never sent along;
- shows up on the Backups page, and its versions can be restored;
- is never trimmed: only the configured folder keeps just the newest *Backups to keep*.

The same applies to an earlier SamSync backup folder after its name was changed.

**Importing from the old wizard** — Settings → *Configuration file* → **Import wizard settings** brings the old wizard's profiles and last selection over once.
- **The file:** `wizard-state.json` under `%LOCALAPPDATA%` is found by itself; *Choose file…* picks it by hand. The entry saved for this config is used; if the folder has moved since, the entry that knows most of its machines is used.
- **Last selection:** the ticked machines become the last send's targets. The per-machine columns become the general options plus per-target exceptions, so every machine keeps exactly what it had. The wizard's excluded files and folders are added to the config's. Dry run and the robocopy-only settings (fast copy, inter-packet gap, retries) are not taken over.
- **Profiles:** they become SamSync profiles in the config. A profile whose name already exists is left as it is.
- **Unknown machines:** machines that are not in the config are skipped and listed.

On computers where the old tool's machine id was pinned with `setx`, set the same value as `SAMSYNC_NODE_ID` (`setx SAMSYNC_NODE_ID LabA-Server`) or pick the machine under Targets → *This machine*.

## Web interface (server mode)

The copy of SamSync on an always-on machine can serve its window to browsers on the network, so the people who send releases need nothing installed. Settings → **Web interface**: set a password (at least 8 characters; only its scrypt hash is stored), choose the port (8780 by default) and whether the network may reach it or this computer only, and switch it on. The section then lists the addresses (`http://<ip>:8780`) and how many browsers are connected. A second, **viewer** password (Settings › Web interface) gives a browser a sign-in that only looks: every call that would change something is refused with a message, and the title bar says *read-only*. A viewer cannot read file contents (file comparisons), cancel anyone's task or see the notification channel's token and URL.

- A browser signs in with the password and gets the same pages, live progress and notifications as the window. A session cookie (HttpOnly, SameSite=Strict) lasts 12 hours of activity; five wrong passwords make that address wait a minute (guesses sent side by side count too, and are checked off the app's main thread); API calls must carry a header a form from another site cannot set.
- Files and folders are picked in a dialog that browses the disks of the computer SamSync runs on. What would act on that computer's desktop — dialogs, opening a file or folder there, window control, installing an update, the integration and the web interface's own settings — is not available from a browser; the **Sign out** button ends the session.
- On a phone or an upright tablet (820 pixels wide or less) the sidebar stays a strip of icons, the pages go to one column and scroll as a whole, and the send bar stays at the bottom of the screen.
- **HTTPS** (off by default) encrypts the connection with a certificate the computer makes for itself: an EC P-256 key for its name and addresses, kept in the user data folder and made again before it runs out or when the addresses change. Browsers warn about it on the first visit; the section shows its SHA-256 fingerprint to compare with the one the browser shows. Without HTTPS the connection is plain HTTP: use it on a trusted network. Whoever signs in can send this computer's files to the machines, so treat the password like an administrator's.
- For a try on one computer: `node scripts/server-demo.mjs` starts the demo with the web interface on `http://127.0.0.1:8780` (test password `samsync-demo`).

## Explorer and Notepad++ menus

The installed app puts the old tool's right-click menus back, and they are **on by default**. They can be switched off under Settings → **Right-click menus**. On every start, and whenever the machine list, the language or these switches change, the app rebuilds them. They always point at the program that is running, so they keep working after an update or a move. The uninstaller removes them.

**Explorer** (files and folders; on Windows 11 under “Show more options”) gets a **SamSync** submenu, built the same way as the old one:

| Entry | Click |
| --- | --- |
| Send to all | sends at once to every enabled machine except this one |
| Review and send… | opens SamSync with the items on the Send page |
| Send with last settings | sends at once with the targets and options of the last reviewed send |
| Restore from backup… | opens Backups with the items and looks on every machine |
| <profile> (profile) | sends at once with the profile's targets and options |
| <group> | sends at once to the whole group, or opens a submenu with “<group> - All” and its machines |
| <machine> | sends at once to that machine (machines outside groups) |

- **Separators** split the menu into all | review and last settings | restore | profiles | groups | single machines.
- **Fitting the menu:** Windows shows a static submenu comfortably up to 16 entries. This machine's own group is expanded first; the other groups are expanded only if they all fit, otherwise each is a single entry. `menuShowNodes` in config.json (`auto`, `always`, `never`; also on the settings page) changes that, as in the old tool.
- **One-click sends** do not touch the Send page list. A send that would delete on a target (mirror from a profile or the last settings) opens the review instead.
- **What the menu starts:** `SamSyncSend.exe`, a small program next to `SamSync.exe` (installed and zip builds). It hands the command line to the running SamSync through a named pipe in a few milliseconds, or starts `SamSync.exe` when nothing is running. The single-file portable build has no such neighbour and starts itself; a second `SamSync.exe` finds the running one and exits before loading anything heavy.
- **Large selections:** up to 100 selected items work. Explorer starts the program once per item, and the requests are merged into one send: 150 ms of quiet through the pipe (400 ms for a second process), 0.4 s / 1.2 s once a second item has arrived, at most 30 s.

**Notepad++** (8.4.8 or later; standard installs and portable ones with `doLocalConf.xml`):
- **Tab menu:** right-clicking a tab shows a **SamSync** folder with the same entries, flat, with a separator per section and per group.
- **Run menu:** the same entries are Run commands.
- **Shortcuts:** they come from `notepadPlusPlusShortcuts` in config.json, for example `{ "wizard:last": "Ctrl+Alt+W" }`, which is also the default. `Ctrl+Alt+W` sends the saved file of the active tab with the last settings, without opening a window. The entry ids are the old ones (`all`, `wizard`, `wizard:last`, `restore`, `profile:<name>`, `group:<name>`, machine ids), and the shortcuts can also be edited in Settings.
- **What changes in the files:** SamSync edits `shortcuts.xml` and `tabContextMenu.xml` as text and only touches entries named `[SamSync] …`. It then signs `shortcuts.xml` in `config.xml` (`shortcutsXmlHMAC`, required since Notepad++ 8.9.6.2).
- **If Notepad++ is open:** Notepad++ writes these files back from memory when it exits, so changes made while it is open would be lost. SamSync writes them again once it has closed.
- **Commands too long:** a command longer than 260 characters (Notepad++'s limit) is left out with a warning.

On a machine that still has the old tool's menus, remove those with `legacy\Uninstall-ContextMenu.bat`; otherwise both menus are shown.

## Command line

```bat
SamSync.exe "D:\Release\Data\settings.json" "D:\Release\Models"
SamSync.exe --to group:Lab-A,NAS "C:\...\Data"
SamSync.exe --to last --yes "C:\...\Data\settings.json"
SamSync.exe --quick "Release → Lab-A"
SamSync.exe --pack "D:\Packs" --since "D:\Packs\Data-20261020-1530.samsync-pack" "D:\Release\Data"
```

`--quick <name>` runs a **quick send** saved on the Send page (sources, targets and options under a name); the same sends sit in the tray menu and the command palette, and one can get a system-wide shortcut key (e.g. `Ctrl+Alt+1`) that works while the app sits in the tray. A quick send saved with "Review first" opens the review instead.

| Argument | Meaning |
| --- | --- |
| paths | added to the Send list |
| `--to <ids>` | machine ids, `group:<name>`, `tag:<name>`, `profile:<name>`, `all`, `last` (the last reviewed send's targets and options), comma separated; opens the review |
| `--yes` | with `--to`: sends at once without the review (what the menu entries use) |
| `--restore` | opens Backups with the items |
| `--hidden` | starts in the tray (used by start at login) |
| `--remove-integrations` | removes the Explorer menu and the Notepad++ entries, then quits (used by the uninstaller) |
| `--plan-only` | prints where each item would go on each target, without a window (the old `-PlanOnly`) |
| `--check-only` | prints whether each target holds the same items, without a window (the old `-CheckOnly`) |
| `--pack <folder>` | writes the items as one pack file into the folder, without a window, and prints the file's path (exit code 0 = written) |
| `--since <pack\|machine>` | with `--pack`: only what changed since that earlier pack file, or what that machine (id or name) does not hold as it is, from its manifest |

Shortcuts: `Ctrl+K` command palette, `Ctrl+/` every shortcut, `Ctrl+,` Settings, `Ctrl+1…9` pages, `Ctrl+Enter` review / send, `Ctrl` `+`/`−`/`0` UI scale, `F12` developer tools.

### Plan and equality check without a window

```bat
start /wait SamSync.exe --check-only --to all "D:\Release\Data"
echo %ERRORLEVEL%
SamSync.exe --plan-only --to profile:Lab-A-PCs "D:\Release\Data\settings.json" | more
```

Both modes use the same settings and config as the app, and they also run while a SamSync window is open. `--to` works as for a send: all targets when it is left out, and `last` and `profile:` bring their per-target settings. The table goes to standard output; the machine, warnings, errors and the summary go to standard error, so the table can be redirected on its own. Column names and state values are ASCII and the same as the old tool's:

- `--plan-only` — one row per item and target: `Source`, `LocalRoot`, `LocalMachine`, `Target`, `Destination`, `Options` (`Backup`, `OnlyNewer`, `Mirror`). Nothing is read on the targets.
- `--check-only` — one row per target: `Target`, `TargetId`, `State`, `Changes`, `Missing`, `DestNewer`, `Extras`. Nothing is written. `State` is one of:
  - `Ayni` — same;
  - `Farkli` — different;
  - `Yok` — none of the items is on the target;
  - `Erisilemedi` — unreachable;
  - `Hata` — reading the target failed.

  Extra files on a target do not make it different by themselves.

Exit code: `0` means the plan was computed or every target is the same. `1` means a difference, a missing item, an unreachable target, or an error (missing source, unknown target, this machine not recognised, unreadable config). The result is also written to `root.log`.

SamSync.exe is a Windows GUI program, so `cmd` does not wait for it by itself. Use `start /wait` to read `%ERRORLEVEL%`, or pipe the output (`| more`; `| Out-String` in PowerShell), which makes the shell wait and sets `$LASTEXITCODE`.

## Auto-update

Settings → Updates; the source is stored in the shared configuration:

| Source | Use |
| --- | --- |
| GitHub | Releases come from GitHub Releases (the workflow below, or `npm run release:github` with `GH_TOKEN`). |
| Web address | Any HTTP(S) folder that holds `latest.yml` and the installers. |
| Network folder | For machines without internet: `npm run release:folder -- "\\server\Dist\SamSync"`. Machines read `latest.yml`, verify the installer with SHA-512 and install it silently. |

Updates are checked at start and every 6 hours, downloaded in the background, and installed with “Restart and install”. That button opens a window of the app's own: the version, its release date and notes, and a warning while a send is still running (installing restarts the app), with **Later** and **Install now and restart**. The version number is the `version` field in `package.json`. On macOS, auto-update needs a signed package.

The GitHub repository is not written in the code: `scripts/dist.mjs` reads it from the git remote (or `GITHUB_REPOSITORY` in CI) at build time and electron-builder stores it in the package.

## Publishing a release

`.github/workflows/release.yml`: bump `version` in `app/package.json`, then create and push a `v<version>` tag:

```bash
git tag v2.1.0
git push origin v2.1.0
```

The workflow tests and packages the app on Windows, macOS and Linux and uploads everything to a GitHub Release (with the `latest*.yml` update feeds). Once all three builds pass, the workflow adds `SHA256SUMS.txt`, publishes the release itself and installed apps get the update; if one fails, the release stays a draft. The release notes are the version's section of [CHANGELOG.md](CHANGELOG.md) in English, with the one from [CHANGELOG.tr.md](CHANGELOG.tr.md) folded under *Türkçe* (`scripts/release-notes.mjs`); the update window shows the part in its own language, and the release is not published without the English section. `ci.yml` runs the type check, the lint and the tests on all three systems for every pull request, and the end-to-end test on Windows and Linux.

**Website.** `pages.yml` builds the project site from the READMEs, the FAQ, the screenshots and the latest versions of the changelogs (`npm run site`, into `site/`) and deploys it to GitHub Pages, on every push that changes those and after every release. Turn it on once: Settings → Pages → Source *GitHub Actions*, then the repository variable `SAMSYNC_PAGES` = `true`.

## Data

| Location | Contents |
| --- | --- |
| `config.json` (the chosen file) | machines, groups, profiles, sync jobs and their schedules, copy and update settings |
| `%APPDATA%\SamSync\settings.json` | specific to this computer: theme, last selections, configuration path, pinned machine, **watches**, tray/startup |
| `…\secrets.json` | SFTP passwords (encrypted with the operating system's secure store) |
| `…\history\` | run history; `…\reports\` a CSV report for every run (`rapor-<time>-<id>.csv`, the last 300 are kept) |
| `…\syncdb\` | last state of two-way syncs |
| `…\log\root.log` | log (rotated at 5 MB); can be redirected with `SAMSYNC_LOG` |
| `…\macs.json` | the MAC addresses learned for waking machines up |
| `…\agent-update\` | the setup of this version, kept for updating other machines |
| `SamSync-data\` next to a portable `SamSync.exe` | all of the above for the portable forms |

**Kept between starts:** besides the files above, the window remembers the open page, the Send tabs with their sources and targets, an unsaved sync job edit and the item on the Backups page. Leaving a page with unsaved settings, or closing the app, asks first.

## Development

```bash
npm install
npm run dev          # Electron with hot reload
npm test             # core tests (real file system, git and file watching)
npm run typecheck
npm run lint         # ESLint: bugs, the rules of hooks, accessibility
npm run e2e          # the built app driven by Playwright: send, compare, undo, and an axe-core scan of the main pages
npm run site         # the project website into ../site
npm run winget -- <version>   # winget manifests of a published version into ../packaging/winget
npm run demo -- .demo     # demo environment with fake target folders + config (.demo/ is not committed)
npm run screenshots       # the README screenshots from the demo, both languages (docs/screenshots)
npm run web -- --user-data .demo/userdata   # core + UI in a browser (http://localhost:5198)
npm run dist:win     # installer + portable exe + zip
```

`dist:win` also compiles `resources/launcher/SamSyncSend.c` (the program the Explorer menu starts) with the Visual C++ compiler found through `vswhere`; without one the package is built without it and the menus start `SamSync.exe` directly.

Layers: `src/core` (engine independent of Electron: configuration, machine detection, transports, planner, executor, git, sync, automation, backups), `src/main` (window, IPC, tray, command line, Explorer and Notepad++ integration, updater), `src/preload`, `src/renderer` (React UI), `src/shared` (shared types, the API contract, the menu entries and `i18n`: the Turkish text is the key, `i18n/en/*.ts`, `i18n/de/*.ts` and `i18n/es/*.ts` hold the English, German and Spanish; `tests/i18n.test.ts` fails when a text has no English, German or Spanish, when placeholders differ, or when a Turkish text is left outside `t()`; `node scripts/add-en.cjs <part> [en|de|es]` appends entries).

## License

Copyright (C) 2026 Samet Kurumahmut

SamSync is free software: you can redistribute it and/or modify it under the terms of the [GNU General Public License version 3](../LICENSE) as published by the Free Software Foundation. It is distributed in the hope that it will be useful, but **without any warranty**; without even the implied warranty of merchantability or fitness for a particular purpose. See the [`LICENSE`](../LICENSE) file for the full text.
