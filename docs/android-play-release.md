# Google Play AAB 发布构建

`.github/workflows/android-play-aab.yml` 是单独的手动发布工作流，不会在普通 push 或 Pull Request 时接触发布密钥。它只允许从 `main` 运行，使用 GitHub Environment `android-production` 中的 secrets 生成已签名 AAB，并将 AAB 保存为 7 天的 Actions artifact；它不会自动上传或发布到 Google Play。

## 使用 Play 上传密钥

若应用已启用 Play App Signing，AAB 应由应用对应的 **upload key** 签名。Google 管理用于向用户分发 APK 的 app-signing key；不要把 Google 管理的 app-signing 私钥放进 CI。已有应用不能随意生成不匹配的新 key；密钥遗失时，应先按 Play Console 流程申请 upload-key reset。本项目按新应用准备：本地生成了 RSA-2048、JKS 格式的 upload keystore，alias 为 `autojsstudio-upload`。私钥文件和含凭证的备份文件位于仓库之外，绝不应提交到仓库或粘贴到聊天中。

本仓库的 GitHub Environment `android-production` 已创建，部署分支限制为 `main`，且已配置下列四个 Environment secrets：

- `ANDROID_UPLOAD_KEYSTORE_BASE64`：上传 keystore 二进制文件的 Base64 文本。
- `ANDROID_UPLOAD_KEYSTORE_PASSWORD`：keystore 密码。
- `ANDROID_UPLOAD_KEY_ALIAS`：upload key 的 alias。
- `ANDROID_UPLOAD_KEY_PASSWORD`：upload key 密码。

新应用仍需在 Play Console 创建应用并登记该 upload key 的公开 PEM 证书，之后才能上传 AAB。证书是公开材料；私钥与密码只保存在 GitHub Environment secrets 及用户的安全备份中。若在其他仓库复用本工作流，需创建同名 Environment、限制部署分支为 `main`，并添加上述四项 secrets。Base64 只是编码，不是加密。

工作流只在 runner 的 `$RUNNER_TEMP` 解码 keystore，文件权限设为仅当前 runner 用户可读；runner 结束后临时文件随运行环境销毁。密码仅作为环境变量传给签名步骤，不写进 Gradle 文件、日志或工件。

## 生成 AAB

在 GitHub Actions 页面选择 **Android Play AAB**，从 `main` 分支手动运行，并填写 `version_code`。该值必须是正整数且高于该 Play 应用此前上传过的所有 versionCode；Expo 配置会验证它并写入 Android `versionCode`。新应用首次构建可从 `1` 开始。运行成功后，从该次 workflow 的 Artifacts 下载 `autojsstudio-play-aab-...`，再按需要手动上传到 Play Console。此工作流只构建产物，不执行 Play 发布。

## 官方依据

- [Android app signing 与 Play App Signing](https://developer.android.com/studio/publish/app-signing)
- [GitHub Environments 与环境 secrets](https://docs.github.com/actions/deployment/targeting-different-environments/using-environments-for-deployment)
- [GitHub Actions secrets 使用与 Base64 文件说明](https://docs.github.com/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions)
- [Expo Android build process](https://docs.expo.dev/build-reference/android-builds/)
