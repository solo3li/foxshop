const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withMainApplication,
  withDangerousMod,
} = require('@expo/config-plugins');

const OFFER_PACKAGE_NAME = 'com.hatly.driver.offer';

const HATLY_OFFER_FOREGROUND_SERVICE_KT = `package ${OFFER_PACKAGE_NAME}

import android.app.ActivityManager
import android.app.Notification
import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.ActivityManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class HatlyOfferForegroundService : Service() {

    companion object {
        const val PREFS_NAME = "HatlyOfferPrefs"
        const val KEY_BASE_URL = "base_url"
        const val KEY_ACCESS_TOKEN = "access_token"
        const val KEY_REFRESH_TOKEN = "refresh_token"
        const val KEY_IS_ONLINE = "is_online"

        const val STATUS_CHANNEL_ID = "hatly_offer_bg_service"
        const val OFFER_CHANNEL_ID = "offers_urgent"
        const val STATUS_NOTIFICATION_ID = 7701
        const val OFFER_NOTIFICATION_BASE_ID = 8800
        const val POLL_INTERVAL_SECONDS = 12L

        @Volatile
        var isServiceRunning: Boolean = false
    }

    private var scheduler: ScheduledExecutorService? = null
    private val notifiedOfferIds = HashSet<String>()

    override fun onCreate() {
        super.onCreate()
        isServiceRunning = true
        createNotificationChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        isServiceRunning = true
        createNotificationChannels()
        val notification = buildStatusNotification()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val serviceType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            } else {
                0
            }
            if (serviceType != 0) {
                startForeground(STATUS_NOTIFICATION_ID, notification, serviceType)
            } else {
                startForeground(STATUS_NOTIFICATION_ID, notification)
            }
        } else {
            startForeground(STATUS_NOTIFICATION_ID, notification)
        }

        startPollingLoop()
        return START_STICKY
    }

    override fun onDestroy() {
        isServiceRunning = false
        stopPollingLoop()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startPollingLoop() {
        if (scheduler != null && !scheduler!!.isShutdown) return
        scheduler = Executors.newSingleThreadScheduledExecutor()
        scheduler?.scheduleWithFixedDelay(
            {
                try {
                    pollPendingOffers()
                } catch (_: Throwable) {
                }
            },
            2L,
            POLL_INTERVAL_SECONDS,
            TimeUnit.SECONDS
        )
    }

    private fun stopPollingLoop() {
        try {
            scheduler?.shutdownNow()
        } catch (_: Throwable) {
        }
        scheduler = null
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        if (nm.getNotificationChannel(STATUS_CHANNEL_ID) == null) {
            val statusChannel = NotificationChannel(
                STATUS_CHANNEL_ID,
                "خدمة استقبال الطلبات الخلفية",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "إشعار مستمر للحفاظ على استقبال عروض التوصيل والمرتجعات"
                setShowBadge(false)
            }
            nm.createNotificationChannel(statusChannel)
        }

        if (nm.getNotificationChannel(OFFER_CHANNEL_ID) == null) {
            val soundUri: Uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val offerChannel = NotificationChannel(
                OFFER_CHANNEL_ID,
                "طلبات التوصيل والمرتجعات العاجلة",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "تنبيهات عاجلة عند وصول طلب توصيل أو مرتجع جديد"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 500, 250, 500, 250, 500)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                setBypassDnd(true)
                setSound(soundUri, audioAttrs)
            }
            nm.createNotificationChannel(offerChannel)
        }
    }

    private fun buildStatusNotification(): Notification {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val contentIntent = PendingIntent.getActivity(this, 0, launchIntent, piFlags)

        return NotificationCompat.Builder(this, STATUS_CHANNEL_ID)
            .setContentTitle("هاتلي كابتن — متصل وبانتظار الطلبات")
            .setContentText("الخدمة المستقلة نشطة لفحص الطلبات والمرتجعات كل 12 ثانية")
            .setSmallIcon(applicationInfo.icon)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentIntent)
            .build()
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

    private fun pollPendingOffers() {
        // Centrifugo handles realtime offers while the app is open in the foreground
        if (isAppInForeground()) return

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val isOnline = prefs.getBoolean(KEY_IS_ONLINE, false)
        val baseUrl = prefs.getString(KEY_BASE_URL, "")?.trim()?.trimEnd('/') ?: ""
        var accessToken = prefs.getString(KEY_ACCESS_TOKEN, "")?.trim() ?: ""

        if (!isOnline || baseUrl.isEmpty() || accessToken.isEmpty()) return

        val tripResp = httpGet("$baseUrl/api/v1/driver/current-trip/", accessToken)
        if (tripResp.first == 401) {
            val refreshed = refreshAccessToken(baseUrl)
            if (!refreshed.isNullOrEmpty()) {
                accessToken = refreshed
            } else {
                return
            }
        }

        val finalTripResp = if (tripResp.first == 401) {
            httpGet("$baseUrl/api/v1/driver/current-trip/", accessToken)
        } else {
            tripResp
        }

        if (finalTripResp.first in 200..299 && !finalTripResp.second.isNullOrEmpty()) {
            try {
                val json = JSONObject(finalTripResp.second!!)
                val offerObj = json.optJSONObject("offer")
                    ?: if (json.optString("status") == "OFFERED") json else null
                if (offerObj != null) {
                    val offerId = offerObj.optString("id", "")
                    if (offerId.isNotEmpty() && !notifiedOfferIds.contains(offerId)) {
                        notifiedOfferIds.add(offerId)
                        val orderNum = offerObj.optString("order_number", "")
                        val storeName = offerObj.optJSONObject("restaurant")?.optString("name")
                            ?: offerObj.optString("restaurant_name", "المتجر")
                        val earnings = offerObj.optString("driver_earnings", "")
                        val title = "طلب توصيل جديد #$orderNum"
                        val body = if (earnings.isNotEmpty()) {
                            "$storeName • أرباحك $earnings ج.م"
                        } else {
                            storeName
                        }
                        showOfferNotification("delivery", offerId, orderNum, title, body)
                    }
                }
            } catch (_: Throwable) {
            }
        }

        val returnsResp = httpGet("$baseUrl/api/v1/driver/returns/", accessToken)
        if (returnsResp.first in 200..299 && !returnsResp.second.isNullOrEmpty()) {
            try {
                val json = JSONObject(returnsResp.second!!)
                val offeredArr = json.optJSONArray("offered_returns")
                if (offeredArr != null && offeredArr.length() > 0) {
                    val retObj = offeredArr.optJSONObject(0)
                    if (retObj != null) {
                        val retId = retObj.optString("id", "")
                        if (retId.isNotEmpty() && !notifiedOfferIds.contains(retId)) {
                            notifiedOfferIds.add(retId)
                            val orderNum = retObj.optString("order_number", "")
                            val customerName = retObj.optString("customer_name", "العميل")
                            val storeName = retObj.optString("restaurant_name", "المتجر")
                            val earnings = retObj.optString("driver_earnings", "")
                            val title = "مهمة إرجاع أوردر #$orderNum"
                            val body = "استلام من $customerName ← $storeName" +
                                if (earnings.isNotEmpty()) " • أرباحك $earnings ج.م" else ""
                            showOfferNotification("return", retId, orderNum, title, body)
                        }
                    }
                }
            } catch (_: Throwable) {
            }
        }
    }

    private fun showOfferNotification(
        offerKind: String,
        offerId: String,
        orderNumber: String,
        title: String,
        body: String
    ) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notifId = OFFER_NOTIFICATION_BASE_ID + (offerId.hashCode() and 0x0FFF)
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        val openIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("offer_kind", offerKind)
            putExtra("offer_id", offerId)
            putExtra("order_number", orderNumber)
        }
        val openPendingIntent = PendingIntent.getActivity(this, notifId, openIntent, piFlags)

        val acceptIntent = Intent(this, HatlyOfferActionReceiver::class.java).apply {
            action = HatlyOfferActionReceiver.ACTION_ACCEPT
            putExtra("offer_kind", offerKind)
            putExtra("offer_id", offerId)
            putExtra("notification_id", notifId)
        }
        val acceptPendingIntent = PendingIntent.getBroadcast(this, notifId + 1, acceptIntent, piFlags)

        val rejectIntent = Intent(this, HatlyOfferActionReceiver::class.java).apply {
            action = HatlyOfferActionReceiver.ACTION_REJECT
            putExtra("offer_kind", offerKind)
            putExtra("offer_id", offerId)
            putExtra("notification_id", notifId)
        }
        val rejectPendingIntent = PendingIntent.getBroadcast(this, notifId + 2, rejectIntent, piFlags)

        val soundUri: Uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

        val builder = NotificationCompat.Builder(this, OFFER_CHANNEL_ID)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 500, 250, 500, 250, 500))
            .setAutoCancel(true)
            .setContentIntent(openPendingIntent)
            .setFullScreenIntent(openPendingIntent, true)
            .addAction(0, "قبول", acceptPendingIntent)
            .addAction(0, "رفض", rejectPendingIntent)

        nm.notify(notifId, builder.build())
    }

    private fun httpGet(urlStr: String, token: String): Pair<Int, String?> {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.let { BufferedReader(InputStreamReader(it)).use { r -> r.readText() } }
            Pair(code, body)
        } catch (_: Throwable) {
            Pair(-1, null)
        } finally {
            conn?.disconnect()
        }
    }

    private fun refreshAccessToken(baseUrl: String): String? {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val refresh = prefs.getString(KEY_REFRESH_TOKEN, "")?.trim() ?: ""
        if (refresh.isEmpty()) return null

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
`;

const HATLY_OFFER_ACTION_RECEIVER_KT = `package ${OFFER_PACKAGE_NAME}

import android.app.ActivityManager
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class HatlyOfferActionReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_ACCEPT = "com.hatly.driver.ACTION_ACCEPT_OFFER"
        const val ACTION_REJECT = "com.hatly.driver.ACTION_REJECT_OFFER"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val offerKind = intent.getStringExtra("offer_kind") ?: "delivery"
        val offerId = intent.getStringExtra("offer_id") ?: return
        val notifId = intent.getIntExtra("notification_id", -1)

        val pendingResult = goAsync()
        Executors.newSingleThreadExecutor().execute {
            try {
                val prefs = context.getSharedPreferences(HatlyOfferForegroundService.PREFS_NAME, Context.MODE_PRIVATE)
                val baseUrl = prefs.getString(HatlyOfferForegroundService.KEY_BASE_URL, "")?.trim()?.trimEnd('/') ?: ""
                val token = prefs.getString(HatlyOfferForegroundService.KEY_ACCESS_TOKEN, "")?.trim() ?: ""

                if (baseUrl.isNotEmpty() && token.isNotEmpty()) {
                    val verb = if (action == ACTION_ACCEPT) "accept" else "reject"
                    if (offerKind == "return") {
                        postAction("$baseUrl/api/v1/driver/returns/$offerId/$verb/", token)
                    } else {
                        val code = postAction("$baseUrl/api/v1/driver/offers/$offerId/$verb/", token)
                        if (code !in 200..299) {
                            postAction("$baseUrl/api/v1/driver/trips/$offerId/$verb/", token)
                        }
                    }
                }

                if (notifId != -1) {
                    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    nm.cancel(notifId)
                }

                if (action == ACTION_ACCEPT) {
                    val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    }
                    if (launchIntent != null) {
                        context.startActivity(launchIntent)
                    }
                }
            } catch (_: Throwable) {
            } finally {
                pendingResult.finish()
            }
        }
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

const HATLY_OFFER_MODULE_KT = `package ${OFFER_PACKAGE_NAME}

import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class HatlyOfferModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "HatlyOfferService"

    @ReactMethod
    fun updateCredentials(
        baseUrl: String,
        accessToken: String,
        refreshToken: String,
        isOnline: Boolean
    ) {
        val prefs = reactContext.getSharedPreferences(
            HatlyOfferForegroundService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        prefs.edit().apply {
            putString(HatlyOfferForegroundService.KEY_BASE_URL, baseUrl)
            putString(HatlyOfferForegroundService.KEY_ACCESS_TOKEN, accessToken)
            putString(HatlyOfferForegroundService.KEY_REFRESH_TOKEN, refreshToken)
            putBoolean(HatlyOfferForegroundService.KEY_IS_ONLINE, isOnline)
            apply()
        }
    }

    @ReactMethod
    fun startService(
        baseUrl: String,
        accessToken: String,
        refreshToken: String,
        promise: Promise
    ) {
        try {
            updateCredentials(baseUrl, accessToken, refreshToken, true)
            val intent = Intent(reactContext, HatlyOfferForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(reactContext, intent)
            } else {
                reactContext.startService(intent)
            }
            promise.resolve(true)
        } catch (t: Throwable) {
            // Never crash if Android 14+ rejects background FGS start
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun stopService(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(
                HatlyOfferForegroundService.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            prefs.edit().putBoolean(HatlyOfferForegroundService.KEY_IS_ONLINE, false).apply()
            val intent = Intent(reactContext, HatlyOfferForegroundService::class.java)
            reactContext.stopService(intent)
            promise.resolve(true)
        } catch (_: Throwable) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun isRunning(promise: Promise) {
        promise.resolve(HatlyOfferForegroundService.isServiceRunning)
    }
}
`;

const HATLY_OFFER_PACKAGE_KT = `package ${OFFER_PACKAGE_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class HatlyOfferPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(HatlyOfferModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
`;

module.exports = function withOfferForegroundService(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    const app = manifest.manifest.application?.[0];
    if (!app) return modConfig;

    if (!Array.isArray(manifest.manifest['uses-permission'])) {
      manifest.manifest['uses-permission'] = [];
    }
    const requiredPerms = [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.USE_FULL_SCREEN_INTENT',
      'android.permission.WAKE_LOCK',
    ];
    for (const perm of requiredPerms) {
      const exists = manifest.manifest['uses-permission'].some(
        (p) => p?.$?.['android:name'] === perm
      );
      if (!exists) {
        manifest.manifest['uses-permission'].push({ $: { 'android:name': perm } });
      }
    }

    if (!Array.isArray(app.service)) app.service = [];
    const serviceName = '.offer.HatlyOfferForegroundService';
    if (!app.service.some((s) => s?.$?.['android:name'] === serviceName)) {
      app.service.push({
        $: {
          'android:name': serviceName,
          'android:enabled': 'true',
          'android:exported': 'false',
          'android:foregroundServiceType': 'dataSync',
          'android:stopWithTask': 'false',
        },
      });
    }

    if (!Array.isArray(app.receiver)) app.receiver = [];
    const receiverName = '.offer.HatlyOfferActionReceiver';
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

  config = withMainApplication(config, (modConfig) => {
    let contents = modConfig.modResults.contents;
    if (!contents.includes('import com.hatly.driver.offer.HatlyOfferPackage')) {
      contents = contents.replace(
        /(package\s+[^\n]+\n)/,
        '$1\nimport com.hatly.driver.offer.HatlyOfferPackage\n'
      );
    }
    if (!contents.includes('HatlyOfferPackage()')) {
      contents = contents.replace(
        /(PackageList\(this\)\.packages\.apply\s*\{)/,
        '$1\n              add(HatlyOfferPackage())'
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
        'app/src/main/java/com/hatly/driver/offer'
      );
      fs.mkdirSync(offerDir, { recursive: true });
      fs.writeFileSync(
        path.join(offerDir, 'HatlyOfferForegroundService.kt'),
        HATLY_OFFER_FOREGROUND_SERVICE_KT
      );
      fs.writeFileSync(
        path.join(offerDir, 'HatlyOfferActionReceiver.kt'),
        HATLY_OFFER_ACTION_RECEIVER_KT
      );
      fs.writeFileSync(
        path.join(offerDir, 'HatlyOfferModule.kt'),
        HATLY_OFFER_MODULE_KT
      );
      fs.writeFileSync(
        path.join(offerDir, 'HatlyOfferPackage.kt'),
        HATLY_OFFER_PACKAGE_KT
      );
      return modConfig;
    },
  ]);

  return config;
};
