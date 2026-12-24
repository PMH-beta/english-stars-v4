#!/bin/bash
# Legt Fotos und Bericht der Probe auf dem Zweig ios-probe-<gerät> ab (.github/workflows/ios.yml).
#   ablegen.sh <gerät> <Text zum Zwischenstand>
# Braucht ZEICHEN (Zugang des GitHub-Laufs, gilt nur für dieses Repo und nur während des Laufs).
set -e
VON="$RUNNER_TEMP/ergebnis"; NACH="$RUNNER_TEMP/ablage"
mkdir -p "$VON"; echo "$(date -u +%H:%M:%S) $2" >> "$VON/ablauf.txt"; echo "$GITHUB_SHA" > "$VON/stand.txt"
rm -rf "$NACH"; cp -R "$VON" "$NACH"; cd "$NACH"
for f in *.png; do
  [ -e "$f" ] || continue
  sips -s format jpeg -s formatOptions 80 -Z 1500 "$f" --out "${f%.png}.jpg" > /dev/null || true
  rm "$f"
done
if [ -e app.txt ]; then tail -c 60000 app.txt > app-ende.txt; rm app.txt; fi
git init -q
git add -A
git -c user.name=github-actions -c user.email=41898282+github-actions[bot]@users.noreply.github.com commit -qm "Probe $1: $2"
git push -qf "https://x-access-token:$ZEICHEN@github.com/$GITHUB_REPOSITORY" "HEAD:refs/heads/ios-probe-$1"
