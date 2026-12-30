# DutyLens — test plan

No test runner is installed (the disk is tight), so this is a manual script for a
real iPhone, plus a desktop pass. Record the result of every line.

## Desktop (Chrome, https or localhost)
1. First run with an empty library → first-run sheet, no errors in the console.
2. Capture a photo with the in-app viewfinder → item appears, badge says VERIFIED.
3. Pinch out on the viewfinder → the preview magnifies, the readout follows, and
   the shot matches what the preview showed. Pinch back in → it returns to 1x.
4. Pinch, then lift → no photo is taken and the screen does not swipe to the
   library. Hold still after a pinch → no burst runs.
5. Tap 0.5x on a camera that reports a zoom range → the ultra-wide value sticks.
6. Settings › Capture › iPhone camera → the sheet screen appears, with a button
   reading "Use the in-app camera and its zoom"; tapping it switches back and the
   viewfinder starts (permission prompt once).
7. Capture with the system sheet path → saves, badge VERIFIED.
8. Reload mid-save (kill the tab during the progress ring) → on next launch the
   item is recovered or quarantined, and the toast says which.
9. Settings › Storage health → Verify entire library → all items still pass.
10. Rename a file inside OPFS (DevTools › Application) → verify lists it as
    missing, reconciliation adopts the renamed file.
11. Truncate a file → verify marks it CHECKSUM and leaves it in place.
12. Export a selection → zip opens, `manifest.csv` lists the same checksums.
13. Restore that zip into a filled library → no duplicates, no overwrites.
14. Turn encryption on, capture, lock, unlock → media readable; wrong passphrase
    → refused.
15. Fill the quota until the low-storage state → captures are blocked with a
    plain reason, not a half-write.
16. Toggle light and dark, check every sheet and the dock.
17. Update test: change a string, deploy, relaunch → prompt appears once a save
    is finished.

## iPhone (installed, standalone)
1. Install from Safari, launch from the Home Screen, camera prompt appears.
2. Photo, video, slo-mo, time-lapse each save.
3. Zoom and torch appear only if reported; a missing control is not a bug.
4. Rotate to landscape mid-capture → the save still verifies.
5. Lock the phone mid-save → return, launch → recovery report.
6. Share a few photos to Mail → one message, each photo its own attachment, an
   empty subject and empty body, the same as sharing from Photos.
7. Share far more than 20 MB to Mail → still one message and the warning toast.
8. Share one photo to Mail → one attachment, empty subject and body.
9. Export a case → still a zip, because the case sheet and manifest belong with it.
10. Background the app with a viewer open → the privacy overlay covers content.
11. Reload the installed app → nothing opens in Camera Roll at any point.
12. Reboot the phone → library intact, health still shows the last state.
10. Turn on the lock, kill the app → relaunch asks for the passphrase.

## Pass criteria
- Every save ends VERIFIED or fails visibly with a retry.
- No item ever reports success before the read-back.
- No media lands in Photos.
- Health states are honest: an altered file never reads Healthy.
