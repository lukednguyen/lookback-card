# Changelog

## 0.16.2

- The hardest flick on the timeline covers 8 hours on phone and desktop alike; dragging is unchanged.

## 0.16.1

- A flick on the timeline covers 3 times more time; dragging is unchanged.

## 0.16.0

- The card is renamed to Lookback Card: use `custom:lookback-card` and `lookback-card.js`.

## 0.15.16

- Text and outline in the light theme use a darker blue, `#02708b` instead of `#0288a8`; the dark theme and the fills are unchanged.
- The bundle is minified; its notices banner and version stay at the top. About 19 % smaller: 743 kB to 605 kB, 201 kB to 183 kB gzipped.

## 0.15.15

- The card works again inside a panel tab: Home Assistant's own `layout` property no longer overwrites a part of the card.

## 0.15.14

- An alert link with a known camera but no valid time selects the camera and goes live, as the old card did; it shows no alert button.
- A link with a time that is missing, not a number, or out of range (more than 60 s ahead or 7 days old) does the same and clears an earlier alert button.

## 0.15.13

- The quality menu opens by the quality button that is on screen, also after a recording and back to live; it closes if that button leaves the page.
- A narrow card on a mouse page opens the quality menu by its button; the bottom sheet is for narrow touch screens only.
- The camera pictures and titles show the pointer cursor.

## 0.15.12

- After a load or a reload the event list stays under the date row while the page settles, until the first touch, key, wheel or click, the first reveal of the selected event, or 5 s after the first events.
- The date row has 4 px padding above and below, the same height as before.
- The card leaves room above itself when it sits high on the page, so at scroll 0 the date row and list never start under the header.
- The header offset uses Home Assistant's safe-area inset variable, so a phone status bar no longer hides part of the list.
- The timing readout also shows the page and layout values; it appears with `debug: true` or `lbc-debug` in the page address.
- The timeline redraws when its recorded band moves by a pixel, so a paused picture's band reaches the playhead as it falls behind.
- In live the recorded blue band ends at the playhead when the picture is near the live edge; while dragging, flicking or gliding it stays at the wall clock less the delay, so all blue remains visible.

## 0.15.11

- Event pictures are the tile size (270 px high) and show only whole: a picture that stops early is asked again, never shown in part.
- At most four event pictures download at once, tiles in view first; a download with no byte for 8 s is cut short and asked again.
- A picture's object URL is freed when its event is gone and on disconnect; loaded pictures are not signed again.

## 0.15.10

- Tapping the camera on screen goes to live from a recording or a coasting timeline; in live it changes nothing.

## 0.15.9

- The timeline's recorded band follows the live edge through a new hour and a recording that stops: an hour is read again about every 30 s until it is 90 s past its end.
- An empty first minute of an hour keeps the band of the hour before, since Frigate saves files 10 to 30 s late.
- A day refresh no longer blanks an hour that already has recorded pieces.

## 0.15.8

- The clip strip marks only real gaps (2 s or more) as a grey section with "Không có ghi hình"; the short gaps between recorded files are not marked.
- The clip strip pictures are eight one-second frames from the recording itself, taken from the middle outwards; a part with no recording shows no picture.
- A touch that stops a coasting or gliding timeline leaves the time where it stopped; a tap on a resting timeline still jumps.
- The clip strip pictures go on when the page is shown again while the clip dialog is open.

## 0.15.7

- Coming back to a live card keeps its last picture on screen with the spinner until the stream returns, instead of black.
- A recording that comes back after a hide shows the loading text at once.
- The timeline shows the hand pointer, and the grab hand only while it is pressed.

## 0.15.6

- The time label follows the timeline while it coasts after a flick, and a recording opens at the time where the coast stops.
- The photo dialog no longer shows the "hold the photo to save" hint.
- The clip play button shows pause while the preview plays and play again when it pauses or reaches the end.

## 0.15.5

- In live, dragging the timeline moves the time label and greys the live dot; release brings the live time and the red dot back.

## 0.15.4

- Event pictures that fail, time out or cannot be signed are tried again after 2 s, 5 s, 15 s, then once a minute, for visible tiles only; a snapshot that fails twice falls back to the thumbnail.
- The recording jump notice names both times and goes after about 4 s on the new picture; it is silent below 10 s.

## 0.15.3

- Scrolling the event list no longer shows the video controls; only touches and moves on the picture do.

## 0.15.2

- A HD stream that falls 2 s behind real time over 10 s drops to SD sooner, after a 3 s warm-up.

## 0.15.1

- The event list opens a new day or camera at its start under the date row; the note stays visible.
- Auto picked on SD probes HD in the background at once; HD shows after 10 s clean, and failed probes wait 1, 2, then 5 min.
- Auto starts on the quality it last showed with a picture, for 12 h.
- A frozen HD picture drops to SD after 3 s; HD reconnects do not cancel the SD run.

## 0.15.0

- Card list entry, starting config and visual editor.
- Keyboard control of the timeline and the clip strip.
- Version shown in the console and the debug readout.
