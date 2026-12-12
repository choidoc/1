package com.seowongas.check;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * 거래명세표 PNG처럼 다른 앱(문자·카카오톡)에 넘길 파일을 content:// 주소로 열어 주는 공급자.
 *
 * 앱은 androidx를 쓰지 않으므로(android.useAndroidX=false, Gradle 없이 aapt2·javac·d8로 빌드)
 * androidx.core의 FileProvider 대신 같은 일을 하는 최소 구현을 둔다.
 * - 파일은 앱 캐시 폴더 아래 {@link #DIR} 에만 두고, 그 밖의 경로는 열지 않는다(경로 조작 차단).
 * - 넘겨줄 때는 Intent.FLAG_GRANT_READ_URI_PERMISSION 으로 읽기만 잠깐 허용한다.
 */
public class ReceiptProvider extends ContentProvider {

    public static final String AUTHORITY = "com.seowongas.check.files";
    public static final String DIR = "share";

    /** 넘길 파일을 두는 곳(앱 캐시/share). 없으면 만든다. */
    public static File shareDir(Context context) {
        File dir = new File(context.getCacheDir(), DIR);
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    /** 캐시/share 안의 파일 하나에 대한 content:// 주소. */
    public static Uri uriFor(Context context, File file) {
        shareDir(context);
        return new Uri.Builder()
                .scheme("content")
                .authority(AUTHORITY)
                .appendPath(DIR)
                .appendPath(file.getName())
                .build();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public String getType(Uri uri) {
        String name = uri.getLastPathSegment();
        String ext = "";
        int dot = name == null ? -1 : name.lastIndexOf('.');
        if (dot >= 0) ext = name.substring(dot + 1).toLowerCase();
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime == null ? "application/octet-stream" : mime;
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
                        String[] selectionArgs, String sortOrder) {
        File file = resolve(uri);
        if (file == null || !file.exists()) return null;
        String[] cols = projection != null ? projection
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = file.getName();
            else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = file.length();
            else row[i] = null;
        }
        cursor.addRow(row);
        return cursor;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode != null && mode.contains("w")) throw new FileNotFoundException("읽기 전용입니다");
        File file = resolve(uri);
        if (file == null || !file.exists()) throw new FileNotFoundException(String.valueOf(uri));
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    /** content://…/share/<이름> 만 허용한다(하위 폴더·../ 차단). */
    private File resolve(Uri uri) {
        if (uri == null) return null;
        if (!AUTHORITY.equals(uri.getAuthority())) return null;
        java.util.List<String> parts = uri.getPathSegments();
        if (parts == null || parts.size() != 2 || !DIR.equals(parts.get(0))) return null;
        String name = parts.get(1);
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("\\")
                || name.contains("..")) return null;
        Context ctx = getContext();
        if (ctx == null) return null;
        return new File(shareDir(ctx), name);
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException("지원하지 않습니다");
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("지원하지 않습니다");
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        throw new UnsupportedOperationException("지원하지 않습니다");
    }
}
