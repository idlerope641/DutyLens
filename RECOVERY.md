# Recovery procedures

## On launch (automatic)
1. Pending rows are read. Committed already → deleted.
2. File present → checksummed, adopted, recorded, reported as recovered.
3. No file and nothing usable → quarantine note, reported as unresolved.
4. Reconciliation flags records with no file as missing and adopts orphan files.
5. The newest items are re-verified in the background.

All of this is on by default and needs nothing from the user.

## Manual
- **Verify entire library** (Settings › Storage health): re-checksums every file,
  flags altered and missing items, then reconciles.
- **Review storage errors**: unresolved writes, altered files and adopted files
  are listed with plain-language causes.
- **Adopted files**: shown with the interaction of a normal item but flagged
  `quarantined`; they are never deleted automatically.
- **Restore from a backup**: merges, skips duplicates by checksum, and adds
  rather than overwrites.

## Case by case
| Symptom | What to do |
| --- | --- |
| "Save failed" | Tap Retry. If it repeats, check free storage; the item is still in the pending list and will be recovered next launch if the bytes landed. |
| Item shows CHECKSUM | The file no longer matches what was saved. Export it before doing anything else, then re-import. |
| Item shows missing | The file is gone but the record is intact. Restore from a backup. |
| Everything gone after an update | Expected only if the origin changed. Same origin keeps data; check the URL matches the installed one. |
| Locked out with no passphrase | Encrypted media cannot be recovered without it. Record it somewhere safe. |
| Storage full | Export and delete in batches; the block threshold stops new captures before they can half-write. |

## What is never done automatically
- No original is deleted to free space.
- No database reset as a repair.
- No silent overwrite on restore.
