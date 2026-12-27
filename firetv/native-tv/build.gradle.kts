plugins {
    id("com.android.application") version "8.7.3"
    id("org.jetbrains.kotlin.android") version "2.0.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21"
}

// Keep generated resources, classes and APKs out of the synced checkout when requested.
providers.environmentVariable("NEXO_TV_BUILD_DIR").orNull?.let { path ->
    layout.buildDirectory.set(file(path))
}

val referenceResources = layout.buildDirectory.dir("generated/reference-resources")
val stageReferenceResources by tasks.registering(Sync::class) {
    into(referenceResources)
    from("../../public/logos/nexo-positiva-splash-v17.png") { into("drawable-nodpi"); rename { "splash_positiva.png" } }
    from("../app/src/interativa/res/drawable-nodpi/nexo_startup_logo.png") { into("drawable-nodpi"); rename { "splash_interativa.png" } }
    from("../../src/assets/logo-nexo-solucoes-visuais.png") { into("drawable-nodpi"); rename { "splash_company.png" } }
    from("../../src/components/player/tv/nexo-lote13-hotpark.png") { into("drawable-nodpi"); rename { "home_hotpark.png" } }
    from("../../public/avatars/usr-default.png") { into("drawable-nodpi"); rename { "visitor_avatar.png" } }
    (1..8).forEach { n ->
        from("../../public/avatars/usr-$n.png") { into("drawable-nodpi"); rename { "visitor_avatar_$n.png" } }
    }
    from("../app/src/positiva/res/drawable-nodpi/tv_launcher.png") {
        into("drawable-nodpi")
        rename { "positiva_tv_launcher.png" }
    }
}
tasks.matching { it.name == "preBuild" }.configureEach { dependsOn(stageReferenceResources) }

val gatewayOrigin = providers.environmentVariable("NEXO_TV_GATEWAY_ORIGIN").orNull.orEmpty()
require(gatewayOrigin.isEmpty() || Regex("https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?").matches(gatewayOrigin)) { "Invalid gateway origin" }
// Stations whose TV data comes straight from the database on the station's computer, with no cloud at all.
val gatewayLocalStations = providers.environmentVariable("NEXO_TV_GATEWAY_LOCAL_STATIONS").orNull.orEmpty()
require(gatewayLocalStations.isEmpty() || gatewayOrigin.isNotEmpty() &&
    Regex("[a-z0-9-]+(,[a-z0-9-]+)*").matches(gatewayLocalStations)) { "Invalid local station gateway configuration" }
fun withLocal(list: String) = (list.split(",") + gatewayLocalStations.split(",")).filter { it.isNotEmpty() }.distinct().joinToString(",")
val gatewayStations = withLocal(providers.environmentVariable("NEXO_TV_GATEWAY_STATIONS").orNull.orEmpty())
require(gatewayStations.isEmpty() || Regex("[a-z0-9-]+(,[a-z0-9-]+)*").matches(gatewayStations)) { "Invalid gateway station list" }
val gatewayScheduleStations = providers.environmentVariable("NEXO_TV_GATEWAY_SCHEDULE_STATIONS").orNull.orEmpty()
val gatewayListenerStations = providers.environmentVariable("NEXO_TV_GATEWAY_LISTENER_STATIONS").orNull.orEmpty()
val gatewayCampaignStations = withLocal(providers.environmentVariable("NEXO_TV_GATEWAY_CAMPAIGN_STATIONS").orNull.orEmpty())
require(gatewayCampaignStations.isEmpty() || gatewayOrigin.isNotEmpty() &&
    Regex("[a-z0-9-]+(,[a-z0-9-]+)*").matches(gatewayCampaignStations)) { "Invalid campaigns gateway configuration" }
require(gatewayListenerStations.isEmpty() || gatewayOrigin.isNotEmpty() &&
    Regex("[a-z0-9-]+(,[a-z0-9-]+)*").matches(gatewayListenerStations)) { "Invalid listener gateway configuration" }
require(gatewayScheduleStations.isEmpty() || gatewayOrigin.isNotEmpty() &&
    Regex("[a-z0-9-]+(,[a-z0-9-]+)*").matches(gatewayScheduleStations)) { "Invalid schedule gateway configuration" }

val permanentSigningPath = providers.environmentVariable("NEXO_TV_SIGNING_FILE").orNull
if (System.getenv("CI") == "true") {
    require(!permanentSigningPath.isNullOrBlank() && file(permanentSigningPath).isFile) {
        "Permanent Nexo TV signing keystore is required in CI."
    }
}

android {
    signingConfigs {
        if (!permanentSigningPath.isNullOrBlank()) {
            create("nexoPermanent") {
                storeFile = file(permanentSigningPath)
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }
    buildTypes {
        getByName("debug") {
            if (!permanentSigningPath.isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("nexoPermanent")
            }
        }
    }
    namespace = "br.com.nexobrasil.nexoplayer.nativecore"
    compileSdk = 35
    defaultConfig {
        applicationId = "br.com.nexobrasil.nexoplayer.nativepilot"
        minSdk = 26
        targetSdk = 35
        versionCode = 71
        versionName = "0.1.81-r30-preview"
        buildConfigField("String", "GATEWAY_ORIGIN", "\"$gatewayOrigin\"")
        buildConfigField("String", "GATEWAY_STATIONS", "\"$gatewayStations\"")
        buildConfigField("String", "GATEWAY_LOCAL_STATIONS", "\"$gatewayLocalStations\"")
        buildConfigField("String", "GATEWAY_SCHEDULE_STATIONS", "\"$gatewayScheduleStations\"")
        buildConfigField("String", "GATEWAY_LISTENER_STATIONS", "\"$gatewayListenerStations\"")
        buildConfigField("String", "GATEWAY_CAMPAIGN_STATIONS", "\"$gatewayCampaignStations\"")
        buildConfigField("String", "SUPABASE_URL", "\"https://qazvgmgdidjhbvcuinpy.supabase.co\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"sb_publishable_BzjxF3H_PSgFYVA3OQIaoA_Pytdg2V3\"")
    }
    flavorDimensions += "station"
    productFlavors {
        create("positiva") {
            dimension = "station"
            applicationIdSuffix = ".positiva"
            manifestPlaceholders["stationIcon"] = "@mipmap/positiva_launcher"
            manifestPlaceholders["stationBanner"] = "@drawable/native_tv_tile"
            resValue("string", "app_name", "Positiva FM Nativo (teste)")
            buildConfigField("String", "STATION_SLUG", "\"positivafm\"")
            buildConfigField("String", "STATION_NAME", "\"Positiva FM\"")
        }
        create("interativa") {
            dimension = "station"
            applicationIdSuffix = ".interativa"
            manifestPlaceholders["stationIcon"] = "@mipmap/interativa_launcher"
            manifestPlaceholders["stationBanner"] = "@drawable/native_tv_tile"
            resValue("string", "app_name", "Interativa FM")
            buildConfigField("String", "STATION_SLUG", "\"interativafm\"")
            buildConfigField("String", "STATION_NAME", "\"Interativa FM\"")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    sourceSets.getByName("main").res.srcDir(referenceResources)
    sourceSets.getByName("positiva").res.srcDir("../app/src/positiva/res")
    sourceSets.getByName("interativa").res.srcDir("../app/src/interativa/res")
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.5.1")
    implementation("androidx.media3:media3-ui:1.5.1")
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.zxing:core:3.5.3")
    implementation("androidx.tv:tv-material:1.0.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
