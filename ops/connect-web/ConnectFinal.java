import com.android.apksig.ApkVerifier;
import java.io.File;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

/** Offline check of a clean install with the single definitive certificate. Reads public APK data only. */
public class ConnectFinal {
    private static String pin(X509Certificate cert) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()));
    }

    private static void require(boolean valid, String message) {
        if (!valid) throw new IllegalArgumentException(message);
    }

    public static void main(String[] args) throws Exception {
        require(args.length == 1, "expected one APK");
        var apk = new File(args[0]);
        var full = new ApkVerifier.Builder(apk).build().verify();
        require(full.isVerified() && full.getSigningCertificateLineage() == null, "unexpected lineage");
        require(full.isVerifiedUsingV2Scheme() && full.isVerifiedUsingV3Scheme(), "signature schemes");
        var signers = full.getSignerCertificates();
        require(signers.size() == 1, "single certificate required");
        var cert = signers.get(0);
        require(!cert.getSubjectX500Principal().getName().toLowerCase(Locale.ROOT)
            .contains("android debug"), "debug");
        for (int api = 24; api <= 36; api++) {
            var result = new ApkVerifier.Builder(apk)
                .setMinCheckedPlatformVersion(api).setMaxCheckedPlatformVersion(api)
                .build().verify();
            require(result.isVerified() && result.getSignerCertificates().equals(List.of(cert)),
                    "wrong signer for API " + api);
        }
        System.out.println(pin(cert));
    }
}
