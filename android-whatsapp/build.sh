#!/bin/bash
set -e
cd /home/ninja/android
export JAVA_HOME=$PWD/jdk PATH=$PWD/jdk/bin:$PWD/sdk/build-tools/34.0.0:$PATH
AJ=sdk/platforms/android-34/android.jar
B=build; rm -rf $B; mkdir -p $B/res $B/gen $B/cls $B/dex
aapt2 compile --dir app/res -o $B/res.zip
aapt2 link -o $B/base.apk -I $AJ --manifest app/AndroidManifest.xml --java $B/gen -A app/assets --min-sdk-version 24 --target-sdk-version 34 --version-code ${VC:-1} --version-name ${VN:-1.0} $B/res.zip
javac --release 8 -cp $AJ -d $B/cls $(find app/src $B/gen -name '*.java') 2>&1 | grep -v "^Note:\|warning" || true
d8 --lib $AJ --min-api 24 --output $B/dex $(find $B/cls -name '*.class')
cp $B/base.apk $B/unsigned.apk
(cd $B/dex && zip -q ../unsigned.apk classes.dex)
zipalign -f 4 $B/unsigned.apk $B/aligned.apk
apksigner sign --ks ${KS} --ks-pass env:KSPASS --key-pass env:KSPASS --ks-key-alias ladybugwa --out $B/ladybug-whatsapp.apk $B/aligned.apk
apksigner verify -v $B/ladybug-whatsapp.apk | head -4
ls -la $B/ladybug-whatsapp.apk
