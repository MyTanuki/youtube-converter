# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# --- ToneCut -------------------------------------------------------------
# youtubedl-android 0.18.1 ships NO consumer rules, so its upstream library/proguard-rules.pro
# is copied here verbatim. commons-compress builds ZIP extra-field classes reflectively
# (Class.newInstance) while YoutubeDL.init unzips Python; without the second rule R8 strips
# them and init fails in release builds only.
-keep class com.yausername.** { *; }
-keep class org.apache.commons.compress.archivers.zip.** { *; }
# In-app Capacitor plugin and its helpers (found reflectively through the bridge)
-keep class io.github.mytanuki.tonecut.** { *; }
