#!/usr/bin/env bash
# 서원가스 현장체크 APK를 Gradle 없이 aapt2·javac·d8·apksigner로 직접 빌드한다.
# (GitHub Actions 권한이 없을 때 로컬에서 같은 결과를 만드는 경로. CI는 build-apk.yml = Gradle)
#
#   ANDROID_HOME=/path/to/sdk JAVA_HOME=/path/to/jdk17 bash tools/build_apk.sh [출력파일]
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${ANDROID_HOME:?ANDROID_HOME 를 지정하세요}"
BT="$ANDROID_HOME/build-tools/34.0.0"
PLATFORM="$ANDROID_HOME/platforms/android-34/android.jar"
OUT="${OUT:-$ROOT/build/manual}"
TARGET="${1:-$ROOT/build/서원가스_현장체크_v1.4.43.apk}"
# 서명 키는 저장소에 두지 않는다. KEYSTORE_FILE(또는 KEYSTORE)로 경로를, KEYSTORE_PASSWORD로 비밀번호를 받는다.
KEYSTORE="${KEYSTORE_FILE:-${KEYSTORE:-$ROOT/keystore/release.jks}}"
: "${KEYSTORE_PASSWORD:?KEYSTORE_PASSWORD 환경변수를 지정하세요 (서명 키 비밀번호)}"
KS_PASS="$KEYSTORE_PASSWORD"
KEY_ALIAS="${KEY_ALIAS:-seowongas}"
VERSION_CODE=1443
VERSION_NAME="1.4.43"

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

echo "[1/6] 리소스 컴파일"
"$BT/aapt2" compile --dir "$ROOT/app/src/main/res" -o "$OUT/resources.zip"

echo "[2/6] 리소스 링크"
# aapt2는 package 속성이 필요하지만, AGP 8은 소스 매니페스트의 package 속성을 거부한다.
# 그래서 빌드 폴더에만 package 속성을 넣은 사본을 만든다.
sed 's|<manifest xmlns:android="http://schemas.android.com/apk/res/android">|<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.seowongas.check">|' \
  "$ROOT/app/src/main/AndroidManifest.xml" > "$OUT/AndroidManifest.xml"
"$BT/aapt2" link \
  -o "$OUT/base.apk" \
  -I "$PLATFORM" \
  --manifest "$OUT/AndroidManifest.xml" \
  --java "$OUT/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  --auto-add-overlay \
  "$OUT/resources.zip"

echo "[3/6] 자바 컴파일"
find "$ROOT/app/src/main/java" "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac --release 11 -encoding UTF-8 -nowarn \
  -classpath "$PLATFORM" -d "$OUT/classes" @"$OUT/sources.txt"

echo "[4/6] dex 변환"
find "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8" --lib "$PLATFORM" --min-api 24 --release --output "$OUT/dex" @"$OUT/classes.txt"

echo "[5/6] APK 묶기·정렬"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
python3 - "$OUT/unsigned.apk" "$OUT/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as z:
    z.write(dex, "classes.dex")
print("classes.dex 추가 완료")
PY
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "[6/6] 서명"
if [ ! -f "$KEYSTORE" ]; then
  echo "서명 키가 없습니다. 먼저 keytool로 만드세요: $KEYSTORE"
  exit 1
fi
mkdir -p "$(dirname "$TARGET")"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$TARGET" "$OUT/aligned.apk"
"$BT/apksigner" verify --print-certs "$TARGET" | head -8

ls -l "$TARGET"
sha256sum "$TARGET"
