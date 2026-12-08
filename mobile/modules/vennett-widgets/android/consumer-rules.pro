# WorkManager crea su base de datos por reflexión: sin esto, R8 la quita en la versión de publicación.
-keep class androidx.work.impl.WorkDatabase_Impl { <init>(); }
-keep class * extends androidx.room.RoomDatabase { <init>(); }
