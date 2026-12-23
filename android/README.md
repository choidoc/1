# 서원가스 현장체크 — 안드로이드 앱

웹 앱(<https://choidoc.github.io/1/>)을 안드로이드 WebView로 감싼 앱입니다. 앱 안의 화면·기능은 모두 웹 앱이므로,
웹 앱을 고치면 APK를 다시 만들지 않아도 앱에 바로 반영됩니다(앱은 열 때마다 사이트를 불러옵니다).

| 항목 | 값 |
| --- | --- |
| 앱 이름 | 서원가스 현장체크 |
| 패키지 | `com.seowongas.check` |
| 버전 | versionCode 1443 / versionName 1.4.43 |
| 최소/대상 SDK | 24 (Android 7.0) / 34 (Android 14) |
| 시작 URL | `https://choidoc.github.io/1/` |

## 앱이 하는 일

- `localStorage`·쿠키 유지 (`domStorageEnabled`, `databaseEnabled`) — 거래처 캐시·설정이 앱을 껐다 켜도 남습니다.
- `choidoc.github.io/1/` 및 하위 경로(`/inspection/`)는 앱 안에서, 그 밖의 주소는 바깥 브라우저/앱에서 엽니다.
- `tel:` 링크는 전화 앱(다이얼)으로, 카카오맵·네이버지도(`map.kakao.com`, `map.naver.com`, `kakaomap://`, `nmap://`) 등은 해당 앱/브라우저로 넘깁니다.
- 안전점검표 **PNG·JSON 저장**: 페이지의 `blob:`/`data:` 다운로드를 가로채 `다운로드/서원가스/` 폴더에 저장합니다(Android 10+는 MediaStore, 그 아래는 앱 전용 폴더).
- 안전점검표 **인쇄**: `window.print()`를 가로채 안드로이드 인쇄(PrintManager, A4)로 넘기고, 인쇄 전후 `beforeprint`/`afterprint` 이벤트를 대신 보내 종이 양식 배치가 되게 합니다.
- **거래명세표 공유·문자**(v1.4.20): 웹 화면(`invoice.js`)이 명세표 PNG(base64)·거래처 전화번호·요약 글을
  `SG.shareReceipt(base64, tel, text, name)` 로 넘기면, 앱이 PNG를 `cache/share/` 에 저장해 `content://` 주소를 만들고
  `ACTION_SEND`(`type=image/png`, `EXTRA_STREAM`, `sms_body`, `address`/`addresses`)로 엽니다. 전화번호가 있으면
  기본 문자 앱(`Telephony.Sms.getDefaultSmsPackage`)으로 먼저 열고, 그 앱이 못 받으면 `createChooser` 공유 시트로 넘어갑니다.
  전화번호가 없으면 곧바로 공유 시트를 엽니다. 이 앱은 androidx를 쓰지 않아(`android.useAndroidX=false`) androidx.core의
  FileProvider 대신 같은 역할을 하는 `ReceiptProvider`(`com.seowongas.check.files`)를 두었습니다 — 앱 캐시의 `share/` 폴더만
  읽기 전용으로 열어 주고, `Intent.FLAG_GRANT_READ_URI_PERMISSION`으로 잠깐만 허용합니다. 그래서 `res/xml/file_paths.xml`은 두지 않습니다.
- **거래명세표 저장**(v1.4.20): `저장`도 `SG.saveBase64`로 바로 받아 `다운로드/서원가스/` 에 저장합니다(페이지 다운로드 가로채기에 기대지 않음).
- 안드로이드 뒤로가기 = WebView 뒤로가기.
- 상태바 `#0b1220`, 포인트 색 `#0b57d0`.

## 빌드

### 1) GitHub Actions (권장)

워크플로 파일은 `tools/github-workflow-build-apk.yml`에 있습니다. 저장소의
`.github/workflows/build-apk.yml` 로 옮겨 두면 `android/`가 바뀔 때마다 APK를 만들어 Artifact
`seowongas-check-apk`로 올립니다. (Pickle의 GitHub 연동 권한에 `workflows` 권한이 없어 이 파일은
자동으로 올리지 못했습니다 — GitHub 웹에서 새 파일로 붙여 넣거나, 연동 권한을 늘리면 됩니다.)

### 2) 로컬/Gradle 없이 (aapt2·javac·d8·apksigner)

JDK 17과 Android SDK(build-tools 34.0.0, platform 34)만 있으면 됩니다.

```bash
export JAVA_HOME=/path/to/jdk-17
export ANDROID_HOME=/path/to/android-sdk     # build-tools/34.0.0, platforms/android-34 필요
KEYSTORE_FILE=/path/outside/seowongas-release-v2.jks KEYSTORE_PASSWORD=... bash tools/build_apk.sh   # → build/서원가스_현장체크_v1.4.43.apk
```

### 3) Gradle

```bash
cd android && gradle assembleRelease          # → app/build/outputs/apk/release/app-release.apk
```

## 배포판에만 들어가는 기본 시트 주소 (저장소에는 없음)

배포하는 APK(v1.4.7~)는 처음 설치했거나 폰 저장소를 비운 뒤에도 설정 탭에 Apps Script 주소를
다시 붙여넣지 않아도 되도록, `localStorage`(`swgas.v1`)의 `meta.url`이 비어 있을 때만 기본 주소를
채워 넣습니다(`MainActivity.INJECT_JS` 앞부분). 그 주소는 공개 저장소에 올리지 않기 위해 이 저장소의
소스에는 **넣지 않았습니다** — 배포판은 원본을 임시 폴더로 복사한 뒤 `DEFAULT_SCRIPT_URL`을 넣어 빌드합니다.
이 저장소 그대로 빌드한 APK는 v1.4.3과 같이 주소를 설정 탭에서 한 번 넣어야 합니다.

## 서명 키

서명 키와 비밀번호는 **이 공개 저장소에 두지 않습니다**(v1.4.43에서 키를 새로 만들고 저장소에 있던 키·비밀번호를 이력에서도 뺐습니다).

- 키스토어 파일: `KEYSTORE_FILE` 환경변수로 지정합니다. 기본값은 `android/keystore/release.jks`(`android/.gitignore`에 들어 있어
  커밋되지 않음)이고, 저장소 밖에 두면 절대경로를 넘깁니다.
- 비밀번호: `KEYSTORE_PASSWORD` 환경변수가 필수입니다. 없거나 비어 있으면 릴리스 서명을 하지 않고 오류로 멈춥니다.
  (`KEY_PASSWORD`를 따로 주지 않으면 `KEYSTORE_PASSWORD`를 키 비밀번호로도 씁니다. alias 기본값 `seowongas`.)
- GitHub Actions에서는 같은 이름의 Actions secrets(`KEYSTORE_PASSWORD`, `KEYSTORE_BASE64` = keystore 파일 base64)로 넘깁니다.

이 키가 바뀌면 이미 설치한 앱 위에 덮어 설치할 수 없어(서명 불일치) 삭제 후 재설치해야 하고, 그때 앱의
`localStorage`(설정한 Apps Script 주소·토큰 등)가 사라집니다. v1.4.43부터 서명 키가 새 키(v2)로 바뀌었으니,
기존 앱(v1.4.26 등)을 지우고 새 APK를 설치한 뒤 설정에서 비밀 토큰을 한 번 넣어 주세요.

## 아이콘

`../icon-512.png`(웹 앱 아이콘)에서 만듭니다.

```bash
python3 tools/make_icons.py    # mipmap-*/ic_launcher(.png), ic_launcher_round, 적응형 전경
```

## 버전 올리기

1. `app/build.gradle.kts`의 `versionCode`/`versionName`
2. `app/src/main/java/com/seowongas/check/MainActivity.java`의 `APP_VERSION_CODE`/`APP_VERSION_NAME`(웹에 알려 주는 값)
3. `tools/build_apk.sh`의 `VERSION_CODE`/`VERSION_NAME`
4. 웹 앱 `sw.js`·`app.js`·`index.html`·README의 캐시 버전
