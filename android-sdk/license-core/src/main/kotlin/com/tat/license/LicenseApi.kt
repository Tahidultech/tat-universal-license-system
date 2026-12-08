package com.tat.license

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.POST
import retrofit2.http.Path
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import java.util.concurrent.TimeUnit

@Serializable
internal data class ApiEnvelope(
    val data: JsonObject? = null,
    val error: String? = null,
)

internal interface LicenseApi {
    @POST("functions/v1/{function}")
    suspend fun post(
        @Path("function") function: String,
        @Body body: JsonObject,
    ): Response<ApiEnvelope>
}

internal fun createLicenseApi(baseUrl: String, publishableKey: String): LicenseApi {
    val authInterceptor = Interceptor { chain ->
        val request = chain.request().newBuilder()
            .header("apikey", publishableKey)
            .header("Authorization", "Bearer $publishableKey")
            .build()
        chain.proceed(request)
    }
    val client = OkHttpClient.Builder()
        .addInterceptor(authInterceptor)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()
    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
    }
    val converter = json.asConverterFactory("application/json".toMediaType())
    return Retrofit.Builder()
        .baseUrl("${baseUrl.trimEnd('/')}/")
        .client(client)
        .addConverterFactory(converter)
        .build()
        .create(LicenseApi::class.java)
}

internal fun jsonBody(vararg values: Pair<String, String?>): JsonObject =
    JsonObject(values.mapNotNull { (key, value) ->
        value?.let { key to JsonPrimitive(it) }
    }.toMap())
