const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withMainApplication,
  withDangerousMod,
} = require('@expo/config-plugins');

const OFFER_PACKAGE_NAME = 'com.nawlny.driver.offer';

const NAWLNY_FIREBASE_MESSAGING_SERVICE_KT = `package ${OFFER_PACKAGE_NAME}

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class NawlnyFirebaseMessagingService : ExpoFirebaseMessagingService() {

    companion object {
        const val PREFS_NAME = "NawlnyOfferPrefs"
        const val KEY_BASE_URL = "base_url"
        const val KEY_ACCESS_TOKEN = "access_token"
        const val KEY_REFRESH_TOKEN = "refresh_token"
        const val KEY_IS_ONLINE = "is_online"

        const val OFFER_CHANNEL_ID = "offers_urgent_v2"
        const val GENERAL_CHANNEL_ID = "general_alerts_v2"
        const val OFFER_NOTIFICATION_BASE_ID = 8800

        private val networkExecutor = Executors.newSingleThreadExecutor()

        fun refreshAccessTokenSync(context: Context, baseUrl: String): String? {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val refresh = prefs.getString(KEY_REFRESH_TOKEN, "")?.trim() ?: ""
            if (refresh.isEmpty() || baseUrl.isEmpty()) return null

            var conn: HttpURLConnection? = null
            return try {
                conn = (URL("$baseUrl/api/v1/auth/token/refresh/").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 8000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Accept", "application/json")
                }
                OutputStreamWriter(conn.outputStream).use {
                    it.write(JSONObject().put("refresh", refresh).toString())
                }
                if (conn.responseCode in 200..299) {
                    val text = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val json = JSONObject(text)
                    val newAccess = json.optString("access", "")
                    val newRefresh = json.optString("refresh", "")
                    if (newAccess.isNotEmpty()) {
                        prefs.edit().apply {
                            putString(KEY_ACCESS_TOKEN, newAccess)
                            if (newRefresh.isNotEmpty()) putString(KEY_REFRESH_TOKEN, newRefresh)
                            apply()
                        }
                        newAccess
                    } else null
                } else null
            } catch (_: Throwable) {
                null
            } finally {
                conn?.disconnect()
            }
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val appContext = applicationContext
        networkExecutor.execute {
            syncDeviceTokenWithBackend(appContext, token)
        }
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        val data = remoteMessage.data
        val event = data["event"] ?: ""
        val offerKind = (data["offer_kind"] ?: "").lowercase()
        val isUrgentOffer =
            event == "NEW_DELIVERY_OFFER" ||
                event == "RETURN_OFFER" ||
                offerKind == "delivery" ||
                offerKind == "return" ||
                offerKind == "assistant"

        if (!isUrgentOffer) {
            super.onMessageReceived(remoteMessage)
            return
        }

        // If driver already has the app open in foreground, let Centrifugo / JS listener open the interactive modal
        if (isAppInForeground()) {
            super.onMessageReceived(remoteMessage)
            return
        }

        val offerId = data["offer_id"] ?: data["return_id"] ?: data["trip_id"] ?: ""
        if (offerId.isEmpty()) {
            super.onMessageReceived(remoteMessage)
            return
        }

        val orderNumber = data["order_number"] ?: ""
        val defaultTitle = if (offerKind == "return") {
            "مهمة إرجاع أوردر #$orderNumber"
        } else {
            "طلب توصيل جديد #$orderNumber"
        }
        val title = data["title"]?.takeIf { it.isNotBlank() }
            ?: remoteMessage.notification?.title
            ?: defaultTitle
        val body = data["body"]?.takeIf { it.isNotBlank() }
            ?: remoteMessage.notification?.body
            ?: ""

        ensureOfferChannel()
        showUrgentOfferNotification(
            offerKind = offerKind.ifEmpty { "delivery" },
            offerId = offerId,
            orderNumber = orderNumber,
            title = title,
            body = body
        )
    }

    private fun isAppInForeground(): Boolean {
        return try {
            val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return false
            val processes = am.runningAppProcesses ?: return false
            processes.any { proc ->
                proc.processName == packageName &&
                    proc.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun resolveOfferSoundUri(): Uri {
        val rawId = runCatching {
            resources.getIdentifier("nawlny_offer_alert", "raw", packageName)
        }.getOrDefault(0)
        if (rawId != 0) {
            return Uri.parse("android.resource://$packageName/$rawId")
        }
        return RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
    }

    private fun ensureOfferChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        if (nm.getNotificationChannel(OFFER_CHANNEL_ID) == null) {
            val soundUri = resolveOfferSoundUri()
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val offerChannel = NotificationChannel(
                OFFER_CHANNEL_ID,
                "طلبات التوصيل والمرتجعات العاجلة",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "تنبيهات فورية بصوت مخصص واهتزاز قوي عند وصول طلب توصيل أو مرتجع جديد"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 600, 250, 600, 250, 600)
                setBypassDnd(true)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setSound(soundUri, audioAttrs)
            }
            nm.createNotificationChannel(offerChannel)
        }

        if (nm.getNotificationChannel(GENERAL_CHANNEL_ID) == null) {
            val generalSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val generalAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val generalChannel = NotificationChannel(
                GENERAL_CHANNEL_ID,
                "إشعارات وتحديثات الكابتن",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "تنبيهات الدعم الفني والحساب والتحديثات العامة"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 350, 150, 350)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setSound(generalSound, generalAttrs)
            }
            nm.createNotificationChannel(generalChannel)
        }
    }

    private fun showUrgentOfferNotification(
        offerKind: String,
        offerId: String,
        orderNumber: String,
        title: String,
        body: String
    ) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val notifId = OFFER_NOTIFICATION_BASE_ID + (offerId.hashCode() and 0x0FFF)
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        val openIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("offer_kind", offerKind)
            putExtra("offer_id", offerId)
            putExtra("order_number", orderNumber)
        }
        val openPendingIntent = openIntent?.let {
            PendingIntent.getActivity(this, notifId, it, piFlags)
        }

        val acceptIntent = Intent(this, NawlnyOfferActionReceiver::class.java).apply {
            action = NawlnyOfferActionReceiver.ACTION_ACCEPT
            putExtra("offer_kind", offerKind)
            putExtra("offer_id", offerId)
            putExtra("notification_id", notifId)
        }
        val acceptPendingIntent = PendingIntent.getBroadcast(this, notifId + 1, acceptIntent, piFlags)

        val rejectIntent = Intent(this, NawlnyOfferActionReceiver::class.java).apply {
            action = NawlnyOfferActionReceiver.ACTION_REJECT
            putExtra("offer_kind", offerKind)
            putExtra("offer_id", offerId)
            putExtra("notification_id", notifId)
        }
        val rejectPendingIntent = PendingIntent.getBroadcast(this, notifId + 2, rejectIntent, piFlags)

        val soundUri = resolveOfferSoundUri()
        val smallIconRes = runCatching {
            resources.getIdentifier("notification_icon", "drawable", packageName)
        }.getOrDefault(0).let { if (it != 0) it else applicationInfo.icon }
        val largeBitmap = runCatching { BitmapFactory.decodeResource(resources, applicationInfo.icon) }.getOrNull()

        val builder = NotificationCompat.Builder(this, OFFER_CHANNEL_ID)
            .setSmallIcon(smallIconRes)
            .apply {
                if (largeBitmap != null) setLargeIcon(largeBitmap)
                if (openPendingIntent != null) setContentIntent(openPendingIntent)
            }
            .setColor(Color.parseColor("#D70F64"))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 600, 250, 600, 250, 600))
            .setTimeoutAfter(65_000L)
            .setAutoCancel(true)
            .addAction(0, "قبول", acceptPendingIntent)
            .addAction(0, "رفض", rejectPendingIntent)

        val notification = builder.build().apply {
            flags = flags or Notification.FLAG_INSISTENT
        }
        nm.notify(notifId, notification)
    }

    private fun syncDeviceTokenWithBackend(context: Context, fcmToken: String) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val baseUrl = prefs.getString(KEY_BASE_URL, "")?.trim()?.trimEnd('/') ?: ""
        var accessToken = prefs.getString(KEY_ACCESS_TOKEN, "")?.trim() ?: ""
        if (baseUrl.isEmpty() || accessToken.isEmpty() || fcmToken.isBlank()) return

        val bodyJson = JSONObject().apply {
            put("token", fcmToken)
            put("platform", "android")
            put("device_name", (Build.MODEL ?: "Android").take(100))
        }.toString()

        val status = postJson("$baseUrl/api/v1/notifications/register-device/", accessToken, bodyJson)
        if (status == 401) {
            val refreshed = refreshAccessTokenSync(context, baseUrl)
            if (!refreshed.isNullOrEmpty()) {
                postJson("$baseUrl/api/v1/notifications/register-device/", refreshed, bodyJson)
            }
        }
    }

    private fun postJson(urlStr: String, token: String, payload: String): Int {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
            }
            conn.outputStream.use { it.write(payload.toByteArray()) }
            conn.responseCode
        } catch (_: Throwable) {
            -1
        } finally {
            conn?.disconnect()
        }
    }
}
`;

const NAWLNY_OFFER_ACTION_RECEIVER_KT = `package ${OFFER_PACKAGE_NAME}

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class NawlnyOfferActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_ACCEPT = "com.nawlny.driver.ACTION_ACCEPT_OFFER"
        const val ACTION_REJECT = "com.nawlny.driver.ACTION_REJECT_OFFER"
        private val actionExecutor = Executors.newSingleThreadExecutor()
    }

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val offerKind = intent.getStringExtra("offer_kind") ?: "delivery"
        val offerId = intent.getStringExtra("offer_id") ?: return
        val notifId = intent.getIntExtra("notification_id", -1)

        val pendingResult = goAsync()
        actionExecutor.execute {
            try {
                val prefs = context.getSharedPreferences(
                    NawlnyFirebaseMessagingService.PREFS_NAME,
                    Context.MODE_PRIVATE
                )
                val baseUrl = prefs.getString(NawlnyFirebaseMessagingService.KEY_BASE_URL, "")?.trim()?.trimEnd('/') ?: ""
                var token = prefs.getString(NawlnyFirebaseMessagingService.KEY_ACCESS_TOKEN, "")?.trim() ?: ""

                if (baseUrl.isNotEmpty() && token.isNotEmpty()) {
                    val verb = if (action == ACTION_ACCEPT) "accept" else "reject"
                    var code = dispatchOfferAction(baseUrl, offerKind, offerId, verb, token)
                    if (code == 401) {
                        val refreshed = NawlnyFirebaseMessagingService.refreshAccessTokenSync(context, baseUrl)
                        if (!refreshed.isNullOrEmpty()) {
                            token = refreshed
                            dispatchOfferAction(baseUrl, offerKind, offerId, verb, token)
                        }
                    }
                }

                if (notifId != -1) {
                    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    nm?.cancel(notifId)
                }

                if (action == ACTION_ACCEPT) {
                    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                        putExtra("offer_kind", offerKind)
                        putExtra("offer_id", offerId)
                    }
                    if (launchIntent != null) {
                        runCatching { context.startActivity(launchIntent) }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                pendingResult.finish()
            }
        }
    }

    private fun dispatchOfferAction(
        baseUrl: String,
        offerKind: String,
        offerId: String,
        verb: String,
        token: String
    ): Int {
        if (offerKind == "return") {
            return postAction("$baseUrl/api/v1/driver/returns/$offerId/$verb/", token)
        }
        val offerCode = postAction("$baseUrl/api/v1/driver/offers/$offerId/$verb/", token)
        if (offerCode == 401) return 401
        if (offerCode !in 200..299) {
            return postAction("$baseUrl/api/v1/driver/trips/$offerId/$verb/", token)
        }
        return offerCode
    }

    private fun postAction(urlStr: String, token: String): Int {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
            }
            conn.outputStream.use { it.write("{}".toByteArray()) }
            conn.responseCode
        } catch (_: Throwable) {
            -1
        } finally {
            conn?.disconnect()
        }
    }
}
`;

const NAWLNY_OFFER_MODULE_KT = `package ${OFFER_PACKAGE_NAME}

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class NawlnyOfferModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "NawlnyOfferService"

    @ReactMethod
    fun updateCredentials(
        baseUrl: String,
        accessToken: String,
        refreshToken: String,
        isOnline: Boolean
    ) {
        val prefs = reactContext.getSharedPreferences(
            NawlnyFirebaseMessagingService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        prefs.edit().apply {
            putString(NawlnyFirebaseMessagingService.KEY_BASE_URL, baseUrl)
            putString(NawlnyFirebaseMessagingService.KEY_ACCESS_TOKEN, accessToken)
            putString(NawlnyFirebaseMessagingService.KEY_REFRESH_TOKEN, refreshToken)
            putBoolean(NawlnyFirebaseMessagingService.KEY_IS_ONLINE, isOnline)
            apply()
        }
    }

    @ReactMethod
    fun clearCredentials(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(
                NawlnyFirebaseMessagingService.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            prefs.edit().apply {
                remove(NawlnyFirebaseMessagingService.KEY_ACCESS_TOKEN)
                remove(NawlnyFirebaseMessagingService.KEY_REFRESH_TOKEN)
                putBoolean(NawlnyFirebaseMessagingService.KEY_IS_ONLINE, false)
                apply()
            }
            promise.resolve(true)
        } catch (_: Throwable) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun openAppNotificationSettings(promise: Promise) {
        try {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
                }
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:" + reactContext.packageName)
                }
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (_: Throwable) {
            promise.resolve(false)
        }
    }
}
`;

const NAWLNY_OFFER_PACKAGE_KT = `package ${OFFER_PACKAGE_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class NawlnyOfferPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(NawlnyOfferModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
`;

module.exports = function withOfferFcmService(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    const app = manifest.manifest.application?.[0];
    if (!app) return modConfig;

    if (!Array.isArray(manifest.manifest['uses-permission'])) {
      manifest.manifest['uses-permission'] = [];
    }
    const permList = manifest.manifest['uses-permission'];
    if (!permList.some((p) => p?.$?.['android:name'] === 'android.permission.POST_NOTIFICATIONS')) {
      permList.push({ $: { 'android:name': 'android.permission.POST_NOTIFICATIONS' } });
    }

    if (!Array.isArray(app.service)) app.service = [];
    // Remove legacy dataSync foreground polling service if present
    app.service = app.service.filter(
      (s) => s?.$?.['android:name'] !== '.offer.NawlnyOfferForegroundService'
    );

    const fcmServiceName = '.offer.NawlnyFirebaseMessagingService';
    if (!app.service.some((s) => s?.$?.['android:name'] === fcmServiceName)) {
      app.service.push({
        $: {
          'android:name': fcmServiceName,
          'android:exported': 'false',
        },
        'intent-filter': [
          {
            $: { 'android:priority': '10' },
            action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }],
          },
        ],
      });
    }

    if (!Array.isArray(app.receiver)) app.receiver = [];
    const receiverName = '.offer.NawlnyOfferActionReceiver';
    if (!app.receiver.some((r) => r?.$?.['android:name'] === receiverName)) {
      app.receiver.push({
        $: {
          'android:name': receiverName,
          'android:enabled': 'true',
          'android:exported': 'false',
        },
      });
    }

    return modConfig;
  });

  config = withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('com.google.firebase:firebase-messaging')) {
      const isKts = modConfig.modResults.language === 'kt';
      const depLine = isKts
        ? '    implementation("com.google.firebase:firebase-messaging:25.0.1")'
        : "    implementation 'com.google.firebase:firebase-messaging:25.0.1'";
      contents = contents.replace(/(dependencies\s*\{)/, `$1\n${depLine}`);
      modConfig.modResults.contents = contents;
    }
    return modConfig;
  });

  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('import com.nawlny.driver.offer.NawlnyOfferPackage')) {
      contents = contents.replace(
        /(package\s+[^\n]+\n)/,
        '$1\nimport com.nawlny.driver.offer.NawlnyOfferPackage\n'
      );
    }
    if (!contents.includes('NawlnyOfferPackage()')) {
      contents = contents.replace(
        /(PackageList\(this\)\.packages\.apply\s*\{)/,
        '$1\n              add(NawlnyOfferPackage())'
      );
    }
    modConfig.modResults.contents = contents;
    return modConfig;
  });

  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const offerDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app/src/main/java/com/nawlny/driver/offer'
      );
      fs.mkdirSync(offerDir, { recursive: true });
      const legacyServicePath = path.join(offerDir, 'NawlnyOfferForegroundService.kt');
      if (fs.existsSync(legacyServicePath)) {
        fs.unlinkSync(legacyServicePath);
      }
      fs.writeFileSync(
        path.join(offerDir, 'NawlnyFirebaseMessagingService.kt'),
        NAWLNY_FIREBASE_MESSAGING_SERVICE_KT
      );
      fs.writeFileSync(
        path.join(offerDir, 'NawlnyOfferActionReceiver.kt'),
        NAWLNY_OFFER_ACTION_RECEIVER_KT
      );
      fs.writeFileSync(
        path.join(offerDir, 'NawlnyOfferModule.kt'),
        NAWLNY_OFFER_MODULE_KT
      );
      fs.writeFileSync(
        path.join(offerDir, 'NawlnyOfferPackage.kt'),
        NAWLNY_OFFER_PACKAGE_KT
      );
      return modConfig;
    },
  ]);

  return config;
};
