# MicMask Anti-Delay (patch v2.1.3)

Repo ini isinya cuma patch anti-delay + workflow build. Source resmi MicMask
v2.1.3 diunduh workflow dari Taocrypt/MicMask, ditimpa file patch di
folder `overlay/`, lalu APK dibangun GitHub Actions.

Cara pakai: buat repo GitHub baru, upload semua isi zip ini, tab Actions
jalan sendiri (atau Run workflow "Build MicMask Anti-Delay"). APK hasil ada
di artifact dan di Release "anti-delay-v1".

APK signing debug sementara: TIDAK bisa menimpa MicMask resmi. Uninstall
dulu yang resmi, model yang sudah terdownload ikut hilang, download ulang.
