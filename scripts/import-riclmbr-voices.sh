#!/usr/bin/env bash
# Copy CC0 gibberish voices from Riclmbr's NPC pack into assets/audio/voices/.
# Download (free): https://riclmbr.itch.io/npc-dialogue-text-sounds-pack-100-text-blips-gibberish-voices-typing-dialogu
# Use the OGG files from the pack's Gibberish Voices folder.
set -euo pipefail
SRC="${1:?Usage: $0 /path/to/unzipped/pack}"
DEST="$(cd "$(dirname "$0")/.." && pwd)/assets/audio/voices"
mkdir -p "$DEST"

copy_one() {
  local src_name="$1"
  local dest_name="$2"
  for ext in ogg mp3 wav; do
  for dir in "$SRC" "$SRC/Gibberish Voices" "$SRC/gibberish_voices" "$SRC/voices"; do
    if [[ -f "$dir/$src_name.$ext" ]]; then
      cp "$dir/$src_name.$ext" "$DEST/$dest_name.$ext"
      echo "  $dest_name.$ext  ←  $src_name.$ext"
      return 0
    fi
  done
  done
  echo "  (skip $dest_name — no $src_name.* found)"
}

echo "Importing into $DEST"
copy_one voice_girl_cheerful girl_1
copy_one voice_boy_excited boy_1
copy_one voice_old_lady old_lady_1
copy_one voice_old_man old_man_1
copy_one voice_shopkeeper shopkeeper_1
copy_one voice_guard guard_1
copy_one voice_happy happy_1
copy_one voice_curious curious_1
copy_one voice_whisper_secret whisper_1
copy_one voice_tiny_creature tiny_1
# Optional extra takes if present
copy_one voice_girl_cheerful girl_2 || true
copy_one voice_boy_excited boy_2 || true
copy_one voice_sad girl_3 || true
copy_one voice_angry boy_3 || true

echo "Done. Hard-refresh the farm — chat should use samples automatically."