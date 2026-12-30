# Video Splitter

A local tool for dealing with a pile of videos saved off TikTok, Instagram and X.

You copy them from your phone into one folder. This sorts that folder into
buckets, then lets you go back into a bucket and cut the clips down.

Nothing is uploaded anywhere. The server runs on your machine and only ever
touches the folder you point it at.

## What it does

- **Sort** a folder of videos into buckets, one key press or click each, with
  the video playing full screen. Buckets are plain folders.
- **Receive videos from your phone** over the Wi-Fi with LocalSend, no cable,
  and know when they are safe to delete from the phone.
- **Catch duplicates:** exact copies, and **look-alikes** (the same video in
  another quality, with a watermark or black bars, or a cut of a longer one),
  shown side by side so you keep the better copy.
- **Edit** like CapCut: split, trim, reorder, speed and slow motion, text,
  auto captions made on your own computer, sounds, crop, blur, transitions,
  templates; export as a video, separate parts or a GIF.
- **Projects:** make a video from pictures and clips with a voice-over.
- **Library:** browse buckets, move or delete clips, pull out audio, tidy up
  the files that are not videos.
- **Claude Code** can drive it for you: filing, cutting, captioning.

## What you need

- **Windows** 10 or 11. It runs on macOS and Linux too, without the desktop
  icon and the other Windows extras.
- **[Node.js](https://nodejs.org)** 20 or newer.
- **[FFmpeg](https://ffmpeg.org)**, on your PATH. Sorting works without it;
  editing, exports, playable copies, captions and look-alikes need it. On
  Windows, `winget install Gyan.FFmpeg` in a terminal installs it.
- **Chrome or Edge**, for the app's window.

The first start downloads the app's packages (`npm install`), which needs an
internet connection that one time. After that it works offline.

## Getting it

```bash
git clone https://github.com/TEMPLE05/video-splitter.git
cd video-splitter
```

Or use the green **Code** button on GitHub and pick **Download ZIP**, then
unzip it somewhere you can find again.

## Starting it

**On Windows**, the everyday way in is the **Video Splitter** icon on your
desktop (see below for making it). It starts the server if it is not already
running, with no console window, and opens the app. On macOS or Linux, see
"On macOS or Linux" below.

**`Video Splitter.bat`** also works, and shows what the server is doing: it
starts the server, waits until it is actually answering, then opens your
browser. Leave the black window open while you work. Closing it stops the app.
Double-click it again while it is already running and it just reopens the tab
rather than complaining about a busy port.

The very first time, **`Video Splitter.bat`** is the way in: double-click it
once, and it installs what the app needs and opens the set-up window.

### The set-up window

It opens the first time, and has two short pages: **Welcome**, then choose
the folder your videos are in. Choosing it takes you straight to sorting.

Everything else waits until you need it:

- **Captions** download their speech model the first time you press
  Captions in the editor (**Quick**, 148 MB, or **Better**, 488 MB).
- **FFmpeg**: if it is missing, one line over the sorting screen says so and
  copies the command that installs it.
- **Desktop icon** and **Start with Windows** are switches in the `?` menu on
  the sorting screen, under **On this computer**, along with whether FFmpeg
  was found.

To open the set-up window again (to change the folder, say), press `?` on the
sorting screen and choose **Set-up window**.

### On macOS or Linux

In a terminal, in the app's folder:

```bash
npm install   # once, needs the internet
npm start     # builds the app and starts it
```

Then open <http://127.0.0.1:5174> in Chrome or Edge. Leave the terminal open
while you work; `Ctrl`+`C` stops the app.

### The desktop icon

Switch on **Desktop icon** in the `?` menu on the sorting screen, or
double-click **`Create Shortcut.bat`** once. Either puts a **Video Splitter**
icon on your desktop. One click on it starts the server if it is not already
running, with no console window, and opens the app in a window of its own
with no tabs or address bar (Chrome or Edge in app mode; nothing to install).

To pin it, right-click the icon and choose **Pin to taskbar**. On Windows 11
you may need **Show more options** first. Windows blocks pinning from a
script, so that right-click is yours to do.

The icon runs `launch.vbs` through `wscript.exe`. Windows will not pin a
script directly, but it will pin a shortcut to a program, and that also lets
the shortcut carry the app's icon.

### Starting it automatically

The server does not survive a restart, so after shutting down your PC the app
icon will report that it is not running. Double-click **`Start with Windows.bat`**
once (or switch on **Start with Windows** in the `?` menu) and the server starts quietly at every login from then on, with no console
window. Run it again to turn that back off.

To stop the server without rebooting, double-click **`Stop Video Splitter.bat`**.
It only stops the process holding this app's port, so other Node programs are
left alone.

### Installing it as a browser app (optional)

You do not need this: the desktop icon already opens the app in its own
window. If you still want a Start menu entry made by the browser, open the
browser menu and choose **Install Video Splitter** (Edge: "Install this site
as an app").

That browser icon is only a window. A web page is not allowed to start a
program, so it cannot start the server: opened while the server is stopped,
it says the app is not running and offers Retry. The desktop icon is the one
that starts everything.

## Working offline

**Offline does not mean always on.** The app needs no internet, but it does need
its own server running on your machine, because a web page on its own cannot
read your folders or run FFmpeg. Shutting down your PC stops that server, and
nothing restarts it unless you ask it to. See "Starting it automatically" above.

It runs with no internet connection. Everything is local: the server, the
interface, your files and FFmpeg.

There are no fonts, scripts or stylesheets loaded from a CDN, and the app
never calls out to any service. Loading the page and using every screen
produces requests only to `127.0.0.1`.

The server also binds to `127.0.0.1` specifically, not `0.0.0.0`, so it is
reachable from this machine and nothing else. Other devices on your network
cannot see it, which also means you cannot open it from your phone.

The one step that needs a connection is `npm install`, and only the first
time. Once `node_modules` exists you can stay offline indefinitely. Delete it
or clone the repo somewhere new and you will need to be online for that one
command again.

## Sorting

Pick a source folder. The picker offers shortcuts to the usual places
(Downloads, Videos, Desktop) with a count of how many videos each holds, a
breadcrumb you can click any level of, and a box to paste a path into. Folders
containing videos show the count, so you can find the right one without opening
each in turn.

Every video sitting directly in that folder becomes the queue. Create buckets,
and each one is made as a real subfolder inside it. Filing a video moves it
into that subfolder.

Because buckets are just folders, the tool picks up a layout you already have.
Point it at a folder that already contains subfolders and those become buckets
on sight.

The buckets float over the video as translucent pills, so you can file with a
click without leaving the clip. After a few seconds of stillness the rest of
the interface fades out and only the video and the bucket bar remain. Any
mouse movement or keypress brings it back.

| Key | Action |
| --- | --- |
| `1`–`9` | File the current video into that bucket |
| `F` or `/` | Find any bucket by typing part of its name; `Enter` files into it |
| `Space` | Play / pause |
| `←` `→` | Seek 5 seconds |
| `M` | Sound on / off |
| `R` | Restart the clip |
| `S` | Skip, leave it in the queue |
| `B` | Back to the video before |
| `U` | Undo the last file |
| `L` | Open the library |
| `?` | Show the shortcut panel |

With many buckets the bar keeps to the lower part of the screen and scrolls,
so it never covers the video's top or the folder button. Only the first nine
buckets have number keys. With more than nine, a **Find**
bubble appears: press `F`, type a few letters, and the bar narrows to the
buckets that match. The arrow keys choose between them and `Enter` files.

Videos start muted, because browsers block autoplay with sound until you
interact with the page. Press `M` once and sound stays on.

### Small touches of motion

The app moves a little, never much. The counts at the top (**sorted** and
**left**) change only the digits that changed, the last digit first. Tab rows
have one pill that slides to the tab you pick, switches slide with a tiny
bounce, and a finished export draws a tick. When something goes wrong, the
message nudges sideways once. While a list of clips or sounds in the editor is
still loading, grey blocks pulse in its place and then fade into the real
thing. The Split at, Into parts and Cut pauses boxes grow from the timeline
and fade away when you close them.

If Windows has **Show animations** turned off, all of this stops and
everything simply appears.

### Duplicates

When the video on screen is already in a bucket, under any name (a "(2)" or
"copy" from saving it twice), a note at the top says where, and that bucket's
bubble is marked "has it". Pressing that bucket does nothing, so it is never
filed twice. Skip it with S, or press Recycle this copy to send this one to
the Recycle Bin. It matches files that are identical; copies that differ
are caught as look-alikes, below.

The same goes for a copy still waiting to be sorted: the note says **Also
waiting to be sorted as** the other name. Only the extra copy (the one called
"(2)" or "copy") offers Recycle this copy, so the pair never both go.

These notes come first and come fast. A copy with the same name (once a
"(2)" or "copy" is ignored) and exactly the same size is recognised from the
list of files alone, without reading anything, so the note shows the moment
the clip does; the contents are compared in the background, and again just
before anything goes to the Recycle Bin. While you watch a clip, the next two
are checked ahead of time. The look-alike check (Compare) waits until the copy
check has found nothing, so it never holds up or replaces an exact-copy note.

When a phone sends everything again, the pile fills with exact copies. A small
banner then says how many waiting videos are exact copies of videos you
already have. **Recycle the extra copies** sends only those to the Recycle
Bin, keeping one of each: the one in a bucket if there is one, otherwise the
one with the plain name. Nothing goes until you press it, and it only ever
takes files that are identical byte for byte.

The check is quick on a big folder: the app keeps a list of every video's
size, and only reads files of exactly the same size as the one on screen.
Skipping past a clip drops its check, so the note for the clip you stop on
shows straight away.

### Look-alikes

The same video often gets saved more than once in ways that make the files
differ: a lower-quality download, the TikTok copy and the Instagram copy, a
version with a watermark or black bars, a second more at the start. Or a short
cut taken out of a longer edit. The app catches those too.

While sorting, a note at the top says when the video on screen **looks like**
one already in a bucket, or looks like a cut from one. Press **Compare** to
see the two side by side, playing in step, with each one's picture size, file
size and length; the sharper copy is marked. Then:

- **Keep this one** on the new video sends the old copy to the Recycle Bin and
  files the new one into its bucket in its place.
- **Keep this one** on the old copy sends the new one to the Recycle Bin.
- **Keep both** when they are different videos after all. That pair is never
  offered again.

Unlike an exact copy, a look-alike is a well-informed guess, so it never stops
you filing; it only says so. Click either video to hear it, and **Line them
up** to play both from the part they share.

To clean up what is already sorted, open the library and press
**Look-alikes**. It lists every pair found across your buckets, the same
video twice first, then cuts. Click one to compare it the same way.

How it works: each video gets a fingerprint once, five tiny snapshots a
second boiled down to their broad shapes, which quality, size, watermarks and
black bars barely change. Two videos match when their snapshots line up at one
steady time offset, and only if what lines up includes several clearly
different moments: a clip that is one steady picture (dark, or mostly black
bars) cannot match a long video just because it is laid out alike. The first time, every video in your buckets is
fingerprinted in the background at low priority, a second or two for a short
clip, so a big library takes a while; you can keep using the app, and the
library's Look-alikes window shows how far it has got. After that, each new
video takes a moment. While sorting, the check on the video on screen starts
once it has been showing for under a second, and stops the moment you move
on, so filing quickly never leaves a trail of checks slowing things down. An
exact copy is reported straight away, without waiting for it. Videos over ten minutes (episodes, films) are left out:
they would take hours, and every clip taken from a film would match it.
Fingerprints live in `.cache/lookalikes`.

### New videos while it is open

Videos that land in the folder while the app is open, sent from your phone
with LocalSend, copied over a cable or dropped in from Explorer, join the
queue on their own, with a small "3 new videos arrived" note. The video you
are watching stays on screen. A video still being sent is only added once it
has fully arrived. For LocalSend, set its **Save to folder** on this PC to
the same folder the app sorts.

### Sending from your phone

The app can receive videos straight from your phone over the Wi-Fi, with the
free [LocalSend](https://localsend.org) app on the phone (App Store or Google
Play). No cable, no internet, and no LocalSend needed on the PC.

1. Click the phone button in the sorter's top bar and switch on
   **Receive with LocalSend**.
2. On the phone, open LocalSend, pick the videos and choose
   **Video Splitter (your PC's name)** from the devices.
3. Press **Accept** on the PC. A bar in the corner shows the progress, and the
   videos join the sorting queue as each one arrives.

- Nothing arrives until you accept it. **Always accept from this phone** skips
  the question for that phone from then on; the phone button's panel lists
  those phones and can forget them.
- LocalSend sends copies; nothing can delete the originals on the phone. When a send
  ends, a note says whether every video arrived whole and is written to the
  disk (then it is safe to delete them from the phone yourself) or names the
  ones that did not, to keep and send again. The note stays until you close it.
- Only videos are taken. Photos and other files in the same send are left
  out, and the question says how many.
- Videos that are already on this PC are not sent again. A video counts as
  already here when the videos folder or any bucket has one with the same name
  (a ` (2)` the app added is ignored) and the same size, and the same checksum
  if the phone sends one. So if a send is stopped, or you send the same
  videos twice, only the missing ones come. The question says how many are new
  and how many are already here, and the note at the end says "arrived" and
  "were already here" separately. If everything is already here, nothing is
  sent and a short note says so.
- While videos come in, the corner card has a **minus** button that shrinks it
  to a small round badge showing the progress; click the badge to open the card
  again. It stays as you left it for the rest of the session. **Stop receiving**
  is a separate link on the card and asks first: videos already here stay, and
  are skipped if you send again. **Keep going** closes the question.
- A name already in the folder becomes `clip (2).mp4`; nothing is
  overwritten. A send larger than the free disk space is turned away.
- The first time, Windows asks whether Node.js may use your networks. Choose
  **Allow** for private networks, or the phone cannot reach the PC.
- If the LocalSend app is also running on this PC, close it: both use the
  same port.

How it is kept safe: the transfer is encrypted (HTTPS, LocalSend's own
protocol). The PC listens for phones on a separate port that serves only
LocalSend's five requests, so the rest of the app is never reachable from the
network, and requests from outside your local network are refused. Phones are
recognised by the certificate they present, not by their name, so another
device cannot pass itself off as a phone you always accept. Each file needs a
one-time token, has to come from the phone that asked, and has to match the
size (and checksum, when the phone sends one) it announced. Files are written
under a temporary name and only appear once complete. The switch stays as you
left it after a restart.

### Changing or clearing the folder

Click the folder button in the top right to open the picker again. The folder
currently in use is shown at the top with a **Stop** button, which unselects it
and takes you back to an empty picker. Nothing on disk is touched, so you can
pick it again later and your buckets will still be there.

Press `Esc` to back out of the picker without changing anything.

### Removing a bucket

Hover a bucket and click the small x, either on the sorting screen or on a
folder tile in the library. Removing is not deleting. Any videos inside move
back to your main folder and rejoin the queue, and only the empty folder goes.

Before offering the button, the app checks everything inside the bucket. It
refuses, and touches nothing, if the bucket holds pulled audio, exported clips,
any folder of your own with something in it, or files that are not videos. The
confirmation says exactly what it found. Empty leftover folders and files
Windows creates on its own, such as `desktop.ini`, do not count.

The folder itself is only ever removed once it is empty, so even a file that
appears at the last moment stops the removal rather than being lost.

## The library

Press `L` or the grid button to open the library. It works like File Explorer:
a page of folders, one per bucket, each showing a frame from its first clip.
Click a folder to open it on its own screen. `Esc`, `Backspace` or the
"Library" link at the top takes you back up a level.

Each card shows a still frame. Rest the pointer on one and it plays a preview.
Click it to watch it in viewing mode (below). The small scissors that appear
on a card open it straight in the editor instead. Coming back from the editor
returns you to the same folder at the same scroll position. Clips you have
worked on carry an **Edited** badge.

### Viewing mode: just watching

Viewing mode plays a folder the way the sorter does: full screen, one clip
after another, the next one starting when a clip ends. Click any clip to start
there. For the first two weeks a small glowing button in the folder's top
bar explains it: rest the pointer on it, or tap it, and a little card shows
how it works, with a **Try it** button that starts from the first clip. The
card folds away a few seconds after the pointer leaves, or with `Esc` or a
click anywhere else. After two weeks the button goes for good; clicking a
clip is always the way in.

`←` and `→`, or the small arrows at the sides, move between clips. `Space`
pauses, `M` turns the sound on or off and `R` starts the clip again. The clip's
name and where you are ("3 of 12 · Travel") sit at the top left, and
everything fades when the pointer rests.

In the bottom corner sits one small scissors. Rest the pointer on it, or tap
it, and a second button slides out beside it: the **auto-advance** switch.
On (a list icon), the next clip plays when one ends; off (a repeat icon), the
clip on screen keeps repeating, as in the sorter. The app remembers your
choice. While the two are apart, the scissors opens the clip on screen in the
editor. Leave them alone for a few seconds, or move the pointer away, and
they join back into the scissors.

`Esc` leaves viewing mode. The folder scrolls to the clip you were last
watching, and a soft ring round it fades away so your eye finds it.
There is no filing or moving here; the sorter is for that. A clip the browser
cannot play gets a playable copy made first, as in the sorter and the editor.

Thumbnails are small images made once per clip and kept in a `.cache` folder
next to the app, never inside your own folders. The first visit to a folder
makes them as you look, a few at a time; after that they appear instantly.

### Choosing clips: move or delete

The round tick in a card's corner selects it, or choose **Select clips** from
the **⋯** menu. `Ctrl`-click also selects, `Shift`-click selects everything
between, and `Ctrl`+`A` selects the whole folder. Once anything is
selected, the top bar shows how many, with buttons to:

- **Move to…** another bucket, or back to the sorting queue to be sorted again.
  Saved edits go with the clips.
- **Delete**, which asks first and names what will go. Clips go to the
  Windows **Recycle Bin** (the Trash on a Mac), where they can be restored.
  Nothing is deleted outright. Exports and pulled audio stay where they are.

`Delete` on the keyboard does the same, and `Esc` lets go of the selection.

### Projects: a video from pictures

A project is a video that starts from nothing rather than from one clip: say,
a set of pictures with a voice-over, transitions and captions. **New project**
is on the library's front page, above the folders. Give it a name
and a shape (tall 9:16, square, portrait 4:5 or wide 16:9), tick the pictures
and clips to start with, in the order you want them, or add pictures from your
computer, and choose how long each picture shows. The editor opens with
everything else there: sounds and voice-overs, transitions, text, captions and
templates.

Projects appear in their folder's **Projects** row, and pick up where you left
off. Exports go to that folder's `edits` folder under the project's name.
Deleting a project removes only its edit; the pictures, sounds and exports
stay.

### Pulling all the audio

**Pull all audio…**, in a folder's **⋯** menu, saves every clip's sound as its
own file in that folder's `audio` subfolder, for listening without the
picture: prayers, talks, songs. **MP3** plays anywhere; **Keep quality**
copies the sound out untouched. Clips already done are skipped, so it is safe
to run again after adding more.

### Tidying up the main folder

Phones save pictures, voice notes and documents next to the videos. When the
main folder has files that are not videos, the library offers **Tidy up**. It
moves them into one folder called `Other files`, sorted into Pictures, Audio,
Documents and Other, and **Put them back** undoes it. Nothing is deleted, and
`Other files` is never mistaken for a bucket.

## Editing

Every tool has one home, so there is only ever one place to look:
**add things on the left, change them on the right, cut on the timeline.**

- **The left: things to add.** Pick a group and its things show as cards,
  each with a line saying what it does:
  - **Media**: the bucket's clips and pictures (click one to add it), a
    **Picture** of your own, and clips from **Other folders**.
  - **Audio**: the bucket's sound files (click one to add it at the playhead)
    and **Add sound** for one from anywhere on your computer.
  - **Text**: **Text** and **Captions**.
  - **Overlays**: **Cover with a clip**, **Picture in picture**, **Logo**,
    **Split screen**.
  - **Effects**: the **filters** (As filmed, Moody, Darker, Spotlight), which
    change the whole video, then **Blur**, **Transitions** and **Templates**.
- **The middle: the picture.** **Safe area** shows where phone apps cover it
  with their buttons and captions. Under it: a frame-accurate clock
  (hours:minutes:seconds:frames), play, mute and full screen.
- **The right: the inspector.** Its title says what it is changing:
  - **Whole video**, when nothing is chosen: the **Frame** (the shape,
    Original, 9:16, 1:1, 4:5 or 16:9, the size and position of the video in
    it, Fill the frame, Move on the picture, and Crop), the **Fill** around
    the video, the **Look**, **Fades** in and out, and **Sound** (the clips'
    own sound on or off, the sounds you added, and saving the clip's sound as
    a file).
  - **Piece 2 of 5**, say, when you click a piece: **Basic** (Punch in) and
    **Speed** (steady or a curve, and the voice). The × or `Esc` goes back to
    the whole video.
  - A **caption**, **text**, **sound**, **overlay**, **blur** or **cut**,
    when you click one: its own settings.
  Settings are rows of name, slider, value and a reset button. A tool that
  opens here has a back arrow and a close button at the top.
- **The bar over the timeline: cutting.** **Split**, **Delete**, **Split
  at…**, **Into parts**, **Cut pauses**, then **Speed** and **Punch in**,
  which open the settings of the chosen piece, or the one at the playhead.

The top bar shows whether the edit is saved, and has Start over, Undo, Redo
and Export. The timeline runs across the bottom with a track for each kind of
thing: **Video** (its speaker switches the
clips' own sound), **Sound** and **Text** (the + adds one; the eye hides texts,
captions and overlays in the preview only). Pieces show what has been done to
them: speed, punch-in, a raised voice, a blended cut. Dropping a picture or a
sound file onto the page adds it to the edit. The playhead stays in the middle and the clip
slides underneath it, shown as a strip of its own frames with its sound drawn
as a waveform below.

The edit is a row of **pieces**. A clip starts as one piece covering the whole
thing. What you see playing is exactly what the export will be: deleted pieces
are skipped, and the gap they leave closes up.

- **Scrub** by dragging the timeline left or right, or with the mouse wheel.
  `Ctrl` + wheel, or the `−` and `+` buttons, zoom in and out. Click the time
  ruler to jump.
- **Split** cuts the piece under the playhead in two, with `S` or the Split
  button. It cuts on the frame you are looking at, even while playing.
- **Split at…** takes a typed time, as `1:15` or as plain seconds. The time is
  a position on the timeline, so it matches the clock beside the play button.
- **Select** a piece by clicking it. It gets a white frame with a handle at
  each end. **Drag a handle** to trim that end; the preview shows the frame you
  are trimming to. **Delete** removes the selected piece.
- **Move** a selected piece by dragging it along the timeline; a blue line
  shows where it will land. `Alt` + `←` `→` moves it one place.
- **Undo** and **redo** cover every change, a hundred steps back.

### Saved as you go

Every change is saved a moment after you make it, and once more as you leave,
so closing the editor, or the whole app, loses nothing. Opening the clip again
picks up exactly where you left off. **Start over** at the top goes back to the
whole clip untouched; it is an undoable step like any other.

Saves are small files in an `.edits` folder next to the app, never in your own
folders. A clip moved to another bucket keeps its edit.

### One video or separate parts

**Export** makes one finished video by default: every piece, in order, joined
into `<clip> edit.mp4`.

**Into parts** cuts the clip into any number of equal pieces, say five, and
switches the export to **separate parts**, one file per piece. A ten minute
video into five parts gives five two-minute files. If you had already made
cuts, it starts again from the whole clip; undo brings your cuts back. You can
switch between one video and separate parts in the export window at any time.

### Hiding a jump cut

When a chunk is cut out of someone talking, the picture jumps and the sound
chops. Four tools hide it:

- **Sound across the cut.** Click the small square on a cut: **Blend** 0.15,
  0.3 or 0.5 s lets the voice before the cut carry on for a moment, fading out,
  while the one after fades in. Every plain cut also gets a tiny fade on its
  own, so the sound never clicks. You hear the blend in the export.
- **Cover this cut with a clip…**, in the same panel, lays another clip (some
  B-roll) over the picture for a moment either side of the cut, while the
  voice carries on underneath. Nobody sees the jump.
- **Punch in** (over the timeline, or a piece's **Basic** settings) zooms a
  piece in a little, 110 to 130%, or every other piece at once, which makes a
  jump between two takes look meant.
- **Cut pauses** (over the timeline) finds the pauses longer than 0.4, 0.6, 1 or 1.5 s and
  cuts them out, keeping a little either side so no word is clipped. Captions
  move with the cuts, and one undo puts it all back.

### Overlays

**Overlays** (on the left) lay a clip or a picture over the video for a stretch. It shows as
a bar marked ▣ in the lanes under the timeline: drag it, or drag its ends, like
a text. Click it for its panel.

- **Cover with a clip**: fills the whole picture, the sound underneath carrying
  on (B-roll).
- **Picture in picture**: a smaller box with rounded corners. Drag it on the
  picture to move it; **Size** and **Corners** sliders shape it.
- **Logo**: a picture in a corner for the whole video.
- **Split screen**: another clip in the top or bottom half of the frame.

An overlay clip is silent unless you turn up **Its sound**. Overlays sit over
the picture and under blurs and captions, in the preview and the export.

### Transitions, fades and more clips

- **Transitions.** Every cut has a small square on the timeline. Click it to
  pick Fade, Black, White, Slide, Wipe, Zoom, Circle or Blur, and how long it
  lasts; **Use on every cut** copies it to all of them. **Transitions** under
  Effects on the left puts one on every cut at once. A transition borrows a
  little footage from just beyond the cut, so the edit keeps its length and
  your song, text and captions stay where you put them. If both pieces run to
  the very end of their clips at that cut, there is nothing to borrow, and the
  panel says so.
- **Fades**, under Whole video on the right, fade the whole video in from
  black and out to black, picture and sound together.
- **Media** on the left adds another clip: one of the bucket's with a click,
  or one from any bucket with **Other folders** into the same edit, after
  the selected piece or at the end. Trim, split and move it like any other
  piece. A clip of a different shape is fitted into the frame with the blurred
  fill.

### Speed

**Speed** changes how fast a piece plays: click the piece, then its **Speed**
tab on the right, or press **Speed** over the timeline, which opens the chosen
piece or the one at the playhead. **Steady** is one speed for the whole
piece, set with a dial: normal at the top, turn it right for faster (up to
10x) or left for slower (down to 0.1x). Drag it, scroll on it or use the arrow
keys, which click through the usual speeds; double-click puts it back to
normal. 0.5x and 2x sit the same distance either side. The piece gets shorter or longer on the timeline to match, and
its label shows the speed.

- **Curve** lets the speed change as the piece plays: slow on the big moment,
  fast in between. A graph shows the piece from left to right and the speed
  from bottom (0.1x) to top (10x), with normal speed through the middle. Drag a
  dot up for faster or down for slower, and sideways to move it; its speed
  shows beside it as you drag, and the speed glides from one dot to the next.
  **+ Add dot** adds one where the playhead is (or double-click the graph),
  **− Delete dot** removes the one you chose, and clicking the graph moves the
  playhead there. The **ready-made curves** beside the graph (slow in the
  middle, slow start, slow finish, speeding up, quick flashes), each shown as
  a little picture of its shape, give you a start to drag about. The new length shows as you drag,
  the preview plays the curve, and the export matches it exactly. Split a
  curved piece and each half carries on the same curve.
  - **Smooth** makes the speed ease in and out of every dot instead of turning
    a sharp corner, for a more natural slow motion. The dots stay exactly
    where you put them.
  - Click a dot and the **arrow keys** nudge it: up and down for its speed,
    left and right for its moment (hold `Shift` for finer steps); `Delete`
    removes it. Its speed and the second it falls at show beside it.
  - **Make it last … s** and **Fit** speed the whole curve up or down evenly,
    keeping its shape, so the piece lasts exactly that long: handy for landing
    on a beat.
  - **Reverse** turns the curve the other way round.
  - On the timeline, a curved piece shows its curve drawn over its frames:
    high where it is fast, low where it is slow.
- **Voice pitch** is a dial: turn it right for a higher voice (chipmunk), left
  for a deeper one, up to an octave either way, at any speed, even normal
  speed. Drag it, scroll on it or use the arrow keys; double-click puts it back
  to **Natural**. **Follow the speed** adds the classic effect on top: faster
  sounds higher, slower sounds deeper. A changed voice is made by FFmpeg with
  [Rubber Band](https://breakfastquay.com/rubberband/), the pitch changer music
  apps use, so it stays clean, with no echo. The preview plays that same
  sound, after a moment of "Preparing the voice…" whenever you change the dial
  (about a second: the part at the playhead is made first, the rest while you
  play)
  or the speed, so what you hear is what you export.
- **Smooth slow motion**, offered when a piece is slowed down, makes up
  in-between frames in the export so slow footage glides instead of
  stuttering. It makes exporting much slower, and the preview does not show
  it.
- **Use on every piece** copies the speed and voice to all of them;
  **Reset** puts a piece back as it was filmed.

Captions listen to the edit at its speeds, so they stay in step.

### Blur

**Blur** hides part of the picture: a face, a name, a number plate. Pick
**Pencil** and paint over what to hide, or drag out a **Box** or an **Oval**.
It is blurred from the playhead to the end of the edit, and shows on the
timeline as a blue bar beside the texts: drag its ends to change when it shows,
or type the times in its panel. Click it to change how strong it is, paint more
of the picture into it, duplicate it or delete it.

On the picture, drag a blur to move it and a corner to size it. If the thing
it hides moves, use **marked spots**: press **+ Mark a spot here**, play on to
where the thing has gone, pause, and drag the blur onto it. A spot is marked
there too, and the blur glides from each spot to the next. Spots show as small
diamonds on the blur's bar and as times in its panel, where a click goes to
one and the × removes it.

### Sound, crop, canvas and pictures

- **Audio** on the left places a song or any sound file at the playhead.
  Click one of the bucket's (audio you pulled out of another clip is listed),
  or use **Add sound** for one from anywhere on your computer; it is copied into the bucket's `audio`
  folder. Add as many as you like, each at its own time: a song underneath, a
  sound effect at 0:04, a voice line later. Each is a green bar: drag it to
  move it, drag its ends to trim it, click it to set its volume, when it
  starts, and where in the file it starts playing from. A first sound that
  covers the whole edit turns the clip's own sound off, so it replaces it;
  turn the clips' own sound back on (Whole video, Sound, or the speaker on
  the Video track) to hear both.
- **Crop…**, under Whole video, Frame, shows the whole picture with a box over it. Drag the box, its
  corners or its edges; pulling the top and bottom edges in crops the height.
  The 9:16, 1:1, 4:5 and 16:9 buttons lock the box to that shape.
- **The shape** of the finished video is set under Whole video, Frame. When the video does not
  fill it, the space around it is filled with a blurred copy of the picture,
  the way TikTok and Shorts do it, with black, or with a **picture** of your
  own, cropped to fill the frame. **Size** makes the video bigger or smaller in
  the frame, **Fill the frame** takes it edge to edge (handy after cropping off
  black bars), its Reset puts it back, and with **Move on the picture** on you
  drag the picture to move the video.
- **Pictures**, under Media, put a still image after the selected piece, or at the end,
  for as many seconds as you choose. It is a piece like any other: drag its
  handles to change how long it shows, or delete it. Pictures from your
  computer are copied into the bucket's `images` folder.

### Text

**Text** adds a line of text at the playhead, showing for three seconds. A
second text added while another is showing goes underneath it rather than on
top. As in CapCut, every text and every sound sits in its own **lane** on the
timeline, one under another: drag a bar along to change when it plays, or up
and down to change lane, and use the **+ Sound** and **+ Text** buttons at the left of the lanes to add one.
In the text panel, **+ Text below** adds a line under the current one that
appears a second after it, and **Duplicate** (`D`) copies it, style and all,
to play right after it. The sound panel has **+ Sound after this**, which
starts the next sound when the current one ends. Type into the box; the tabs underneath set the rest:

- **Font:** Clean, Heavy, Black, Narrow, Serif, Type, Hand and Script, plus
  any font you import. **Import font…** takes a `.ttf`, `.otf`, `.woff` or
  `.woff2` file, such as a free one from Google Fonts or DaFont; it is kept in
  a `.fonts` folder next to the app and offered for every clip from then on.
- **Style:** Outline, Box, Pill, Marker, Shadow, Lifted, Neon, Hollow and
  Plain.
- **Animation:** when the text shows, typed exactly (from 0:02 to 0:05, say),
  and three choices: how it arrives (**In**: Pop, Fade, Rise, Drop, Zoom,
  Typewriter), how it leaves (**Out**: Fade, Pop, Sink, Lift, Zoom), and what
  it does while showing (Wobble, Bounce, Pulse). Several texts with their own
  times make a sequence: one line, then the next. Hand lettering wobbles by
  default, a small shake eight times a second, like a line drawn by hand.
- **Colour**, and a size slider.

Drag the text on the picture to move it; it snaps to the middle. On the
timeline it is an amber bar: drag it to change when it shows, or drag its ends
to change how long. Text is drawn by the editor and laid over the video on
export, animation included, so the finished file looks exactly like the
preview.

### Auto captions

**Captions** listens to the speech in the edit and writes it out a few words
at a time, the way TikTok and CapCut show them. They are violet bars on the
timeline.

- **They follow your edits.** Each word remembers the moment of the clip it
  was heard in, so change the speed, use a speed curve, trim, split, move or
  delete pieces afterwards and the captions move with the footage: slowed
  words stay up longer, and words in a part you cut out go (put the part back
  and they come back). Words you fixed by hand stay fixed. Captions made from
  an added sound, such as a voice-over, follow that sound instead.
- **Remove all captions**, in the Captions window or the panel of any
  caption, clears them all to start again; `Ctrl`+`Z` brings them back.
- **Check them before you export.** Speech recognition gets names and unusual
  words wrong sometimes. Click any caption, on the picture or the timeline, to
  fix a word. Nothing is final until you export, and the export window reminds
  you.
- **Names and words to spell right** is a list, remembered between clips, such
  as `Messi, Inter Miami`. A heard word that is close to a listed name, like
  "Messy", is written the listed way.
- **Translate into English** turns speech in another language into English
  captions.
- **Listen to** chooses what is heard: the clips' own sound, the added sounds
  (a voice-over, say), or both. Leave a song out to caption only the voice.
- **Ready-made looks**, one click each, in the Captions window and the
  **Ready-made** tab of any caption: **Dark box** (white words on a dark block
  as long as each line), **Yellow word** (small white words, the one being
  said turning yellow), **Box + yellow word**, and **Bold outline**. They
  change every caption, and captions made later.
- **They hear the voice as filmed.** Even on a piece slowed down, sped up or
  with its voice raised, the captions program listens to the clip as it was
  recorded, which it understands far better, then places the words onto your
  edit. Word timings are tidied, so a caption never hangs on screen through a
  pause or flashes past too fast to read.
- **Word by word** is an animation for captions: the word being spoken lights
  up in a second colour. **Use this look for all captions** copies one
  caption's font, style, colour, size, place and animation to every caption.

Captions are worked out on this computer by [whisper.cpp](https://github.com/ggml-org/whisper.cpp);
nothing is uploaded. The first time anyone asks for captions, the app offers a
one-time download into a `.tools` folder next to it: the program (8 MB) and a
language model, **Quick** (148 MB) or **Better** (488 MB). After that it works
offline. A short clip takes a few seconds; a nine-minute episode about a
minute. On macOS and Linux, install whisper.cpp so `whisper-cli` is on your
PATH and the app uses that instead.

### Look

**Look**, under Whole video on the right, tones the picture, the way moody
edits do:

- **Darker / Brighter**, from the middle (as filmed) either way.
- **Moody**: less colour and more contrast, the dark, serious look.
- **Vignette**: shades the four edges so the eye goes to the middle, from
  barely there to strong. Drag the ring on the picture to move the light onto
  the player.

**Moody**, **Darker** and **Spotlight** are ready-made starting points, as
filter cards under Effects on the left or the menu beside Look. Texts
and captions are never darkened, and the export looks the same as the
preview. The vignette stays where you put it; it does not follow anyone
around.

### Templates

A template is a saved crop, shape and fill, caption style, look and fades, under a
name such as "TikTok vertical". In **Templates**, type a name at the top, tick
the parts to include and save; the list below puts a saved template on any
clip in one go. A template can also make the captions straight away, in its
saved style.

A crop saved on a tall clip still works on a wide one: it keeps the same output
shape and the same centre. Using a template is one undo step.

### Pulling the audio out

**Save the clip's sound as a file…**, under Whole video, Sound, writes the clip's whole soundtrack to its own file in an
`audio` subfolder beside the bucket. The video is not modified.

**Keep quality** copies the existing audio straight out into an `.m4a`. It is
instant and bit for bit identical, because nothing is re-encoded. **As mp3**
converts instead, which more players accept but does lose a little quality to
the second encode. A whole bucket can be done at once from its library page.

### Exporting

Exports go into an `edits` subfolder inside the bucket the clip came from.
Originals are never modified, and the export window shows the full path after
it finishes.

```
<your folder>/
  Clips/
    long clip.mp4              the original, untouched
    edits/
      long clip edit.mp4       one finished video
      long clip edit.srt       its captions as a subtitle file, if asked for
      long clip part 1.mp4     or one file per piece
      long clip part 2.mp4
```

The export window offers:

- **Video (MP4)** or **GIF**. A GIF is a small looping picture with no sound,
  up to a minute long.
- **Quality:** High (best picture, bigger file), Standard, or Small (at most
  1280 pixels tall, for sending on).
- **Also save the captions as a subtitle file**, an `.srt` beside the video.

A progress bar shows how far along it is, and **Stop** ends it part way;
nothing half-written is left behind. Nothing is ever overwritten: a name that
is already taken becomes `… (2).mp4`, even for two exports started together.

| Key | Action |
| --- | --- |
| `Space` | Play / pause |
| `S` or `Ctrl`+`B` | Split at the playhead |
| `Delete` | Delete the selected piece or text |
| `Alt` + `←` `→` | Move the selected piece one place |
| `Ctrl`+`Z` | Undo |
| `Ctrl`+`Shift`+`Z` or `Ctrl`+`Y` | Redo |
| `←` `→` | One frame back or forward, hold `Shift` for a second |
| `Home` `End` | Start or end of the edit |
| `+` `−` | Zoom in or out |
| `M` | Mute the preview only |
| `Esc` | Close a panel, deselect, then back to the library |

### Accurate versus fast

Exports re-encode, which makes every cut land on the exact frame you chose. It
takes a few seconds for a short clip.

When exporting separate parts with nothing added, a "fast cut" option
stream-copies instead. It is close to instant, but a stream copy can only start
on a keyframe, so each part starts on the keyframe at or before the point you
chose. The export window says exactly where each part really starts. The file
holds only what plays: no hidden footage before the start.

Text subtitles already inside a clip (SRT, ASS, WebVTT) are kept, retimed to
the edit: lines in pieces you cut out disappear, and the rest move with their
pieces. Picture subtitles from Blu-ray or DVD rips cannot go into an mp4 and
are left out.

## Driving it from Claude Code

Video Splitter can be driven by Claude Code: you say what you want done
("file the last ten clips into the right buckets", "cut the quiet starts off
every clip in dragons and export them small", "caption this one and put a
title on it") and Claude does it through the app, so the result shows up in
the library and the editor as if you had clicked it yourself.

This works through MCP, a standard way for a program to offer its actions to
an AI assistant. `server/mcp.js` offers sixteen: see what is waiting and what
is in each bucket, file a clip, look at frames from a clip, get a transcript
with the quiet stretches marked, read and set a clip's edit (cuts, speeds,
transitions, texts, sounds, look), add captions, export, and forget an edit.
It does nothing the app itself cannot do, and never touches the video files
directly.

To turn it on, open the Video Splitter folder in Claude Code (it reads the
`.mcp.json` there and asks once whether to allow the server) and have the app
running. Then just ask. Claude works from the transcript and from frames it
pulls out, not by watching the video, so "cut where nobody is talking" works
better than "cut to the funniest bit"; look at what it did before you post it.

Texts, captions and blurs are drawn by the editor in the browser, so an export
asked for through Claude leaves them out and says so. Export those from the
app, or ask for the captions as a .srt file beside the video.

If the app runs on another port, add `"env": { "VIDEOSPLITTER_URL": "http://127.0.0.1:PORT" }`
to the server's entry in `.mcp.json`.

## Safety

- Filing moves files, never copies, and never overwrites. A name collision
  becomes `clip (2).mp4`.
- Every filing is undoable for the whole session.
- Removing a bucket only removes it from the bar. The folder and the videos
  already filed into it stay on disk.
- Deleting clips from the library sends them to the Recycle Bin after asking,
  never deletes them outright.
- Tidying up only moves files, into one folder, and can be put back.
- Moves fall back to copy-then-delete when a bucket is on another drive.
- Exports are written alongside the original, never over it.
- Every path the server touches is checked to resolve inside the source
  folder.
- The server listens on this computer only, and answers only its own window:
  a request from another website's page, or from a site pretending to be
  this address, is refused.
- The captions program and language models are checked against their
  publishers' SHA-256 checksums before they are used.

## Formats

`.mp4`, `.m4v`, `.mov` and `.webm` play in the browser as they are. `.mkv` and
`.avi`, and HEVC phone videos on a computer without the HEVC decoder, get a
playable copy the first time they are opened, in the sorter or the editor,
with a progress bar. When the picture inside is already H.264 the copy is
just repackaged and takes seconds; otherwise it is re-encoded at up to 720p.
Copies live in `.cache/previews`, never beside your videos, and are found
again after a video is filed. Exports always read the original file.

## Configuration

`videosplitter.config.json` is written next to `package.json` and holds the
source folder, the bucket list, your saved looks, the phones you always accept
from, and the look-alike pairs you chose to keep both of. Delete it to start
clean.

`.edits` holds your saved edits. Deleting it loses the cuts you have not
exported yet, so leave it unless you mean to.

`.cache` holds the library's thumbnails, the editor's frame strips,
waveforms and captions, playable copies, and the look-alike fingerprints. It is safe to delete at any time; they are simply made
again as needed.

`.tools` holds whisper.cpp and its language model, once downloaded for
captions. Deleting it just means downloading them again next time.

`.fonts` holds the fonts you imported for text.

`.localsend` holds this PC's LocalSend certificate, made once when you first
switch on phone sending. Delete it and phones see the PC as a new device.

All of these are gitignored, so none of them ever goes to GitHub.

## Layout

```
server/index.js       API: scans folders, streams video, moves files, renders exports
server/captions.js    Downloads whisper.cpp on first use and transcribes the edit
server/edits.js       Saves each clip's edit as you work
server/library.js     Recycle Bin, moving clips between buckets, tidying up
server/fonts.js       Fonts imported for text
server/projects.js    Projects: videos started from pictures, kept in .edits/projects
server/speed.js       Speed and slow-then-fast ramps for the picture and the sound
server/dupes.js       Finds the same video already in a bucket, whatever its name
server/lookalikes.js  Fingerprints videos to find look-alikes: other copies, and cuts
server/arrivals.js    Watches the folder so new videos join the queue as they land
server/localsend.js   Receives videos from a phone over LocalSend
server/localsend-cert.js  The PC's LocalSend certificate, made once
server/previews.js    Playable copies of videos the browser cannot play
server/voices.js      A piece's sound with its voice raised or lowered, for the preview
server/mcp.js         The app's actions as MCP tools, for Claude Code
src/Projects.jsx      Project cards and the New project window
src/Compare.jsx       Two look-alikes side by side, and the library's list of them
src/App.jsx           Switches between sorting, library and editor
src/Sorter.jsx        The sorting screen, owns its keyboard handling
src/Player.jsx        Video stage and transport for sorting
src/Setup.jsx         The set-up window
src/Extras.jsx        The ? menu's "On this computer": FFmpeg, desktop icon, start with Windows
src/Phone.jsx         Receiving from a phone: the panel, the question, progress and notes
src/CopyGate.jsx      Makes a playable copy before the editor opens one that needs it
src/MakingCopy.jsx    Progress while a playable copy is made
src/Library.jsx       Folder page and clip grid, File Explorer style, selection
src/Thumb.jsx         Thumbnail loader, capped at three requests at once
src/ConfirmRemove.jsx Checks a bucket's contents before allowing removal
src/Editor.jsx        The editor screen and its tools
src/editor/model.js   The edit as a list of pieces, and the operations on it
src/editor/curve.js   Speed curves: the maths the preview and the export share
src/editor/grade.js   The Look tool: tone and vignette, for the preview and the export
src/editor/layers.js  Overlays: B-roll, picture in picture, logos, split screen
src/editor/LayerStack.jsx  Overlays on the picture in the preview
src/editor/quiet.js   Finding and cutting the pauses
src/editor/follow.js  Captions that follow the video when speeds and cuts change
src/editor/Timeline.jsx    Canvas timeline: frames, waveform, trimming, moving, cuts
src/editor/usePlayback.js  Plays the edit: two players, clips, pictures, transitions, song
src/editor/Stage.jsx  The picture as exported: crop, canvas, fill, blends, text
src/editor/text.js    Draws and animates text, the same for preview and export
src/editor/blur.js    Blurs: their shapes, marked spots and the masks the export uses
src/editor/frame.js   Size of the finished frame, matching the server
src/editor/fonts.js   Loads imported fonts into the browser
src/editor/panels.jsx Panels under the timeline: text, sound, transitions, splitting
src/editor/sheets.jsx Windows: export, captions, looks, adding clips and media
src/SourcePicker.jsx  Server-side folder browser
src/icons.jsx         Inline SVG icon set
src/api.js            Fetch wrappers
src/styles.css        All styling
```

## Licence

The code is free to use, change and share under the [MIT licence](LICENSE).
The licence covers the code only: the photo and sound in the set-up window
(`assets/`) are not included in it.

## Credits

The photo in the set-up window shows Lionel Messi. Video Splitter is a personal,
free project and is not affiliated with, sponsored by or endorsed by Lionel Messi.

Receiving from a phone speaks the open [LocalSend protocol](https://github.com/localsend/protocol),
which is published for anyone to implement. The code here was written for this
project and contains none of LocalSend's code. Video Splitter is not affiliated
with or endorsed by LocalSend; it is simply compatible with the free LocalSend
app on your phone.
