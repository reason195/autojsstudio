const { withAppBuildGradle } = require("expo/config-plugins");

const SIGNING_BLOCK_MARKER =
  "// AutoJs6 Mobile Studio Play upload-key signing (CI only)";

const SIGNING_BLOCK = `
${SIGNING_BLOCK_MARKER}
if (System.getenv("ANDROID_RELEASE_SIGNING_REQUIRED") == "true") {
    def uploadKeystorePath = System.getenv("ANDROID_KEYSTORE_FILE")
    def uploadKeystorePassword = System.getenv("ANDROID_UPLOAD_KEYSTORE_PASSWORD")
    def uploadKeyAlias = System.getenv("ANDROID_UPLOAD_KEY_ALIAS")
    def uploadKeyPassword = System.getenv("ANDROID_UPLOAD_KEY_PASSWORD")

    if (!uploadKeystorePath || !uploadKeystorePassword || !uploadKeyAlias || !uploadKeyPassword) {
        throw new GradleException("Required Android upload signing environment variables are missing.")
    }

    android {
        signingConfigs {
            playUpload {
                storeFile new File(uploadKeystorePath)
                storePassword uploadKeystorePassword
                keyAlias uploadKeyAlias
                keyPassword uploadKeyPassword
            }
        }
        buildTypes {
            release {
                signingConfig signingConfigs.playUpload
            }
        }
    }
}
`;

module.exports = function withAndroidUploadSigning(config) {
  return withAppBuildGradle(config, (modConfig) => {
    const contents = modConfig.modResults.contents;

    if (contents.includes(SIGNING_BLOCK_MARKER)) {
      return modConfig;
    }

    modConfig.modResults.contents = `${contents.trimEnd()}\n\n${SIGNING_BLOCK}`;
    return modConfig;
  });
};
