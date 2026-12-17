import com.android.apksig.ApkVerifier;
import com.android.apksig.SigningCertificateLineage;
import java.io.File;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

/** Offline check of the first Connect signing rotation. Reads public APK data only. */
public class ConnectRotation {
    private static String pin(X509Certificate cert) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()));
    }

    private static void require(boolean valid, String message) {
        if (!valid) throw new IllegalArgumentException(message);
    }

    public static void main(String[] args) throws Exception {
        require(args.length == 1, "expected one APK");
        var apk = new File(args[0]);
        var lineage = SigningCertificateLineage.readFromApkFile(apk);
        require(lineage != null, "missing rotation");
        var chain = lineage.getCertificatesInLineage();
        require(chain.size() == 2, "unexpected lineage");
        var before = chain.get(0);
        var after = chain.get(1);
        require(!before.equals(after) && !after.getSubjectX500Principal().getName()
            .toLowerCase(Locale.ROOT).contains("android debug"), "invalid successor");
        var cap = lineage.getSignerCapabilities(before);
        require(cap.hasInstalledData() && cap.hasPermission() && !cap.hasRollback()
            && !cap.hasAuth() && !cap.hasSharedUid(), "capability mismatch");
        for (int api = 24; api <= 36; api++) {
            var result = new ApkVerifier.Builder(apk)
                .setMinCheckedPlatformVersion(api).setMaxCheckedPlatformVersion(api)
                .build().verify();
            require(result.isVerified() && result.getSignerCertificates()
                .equals(List.of(api < 33 ? before : after)), "wrong signer for API " + api);
        }
        System.out.println(pin(before) + " " + pin(after));
    }
}
