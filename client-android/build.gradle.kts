@file:Suppress("RedundantSemicolon")

buildscript {
  repositories {
    google();
    mavenCentral();
    gradlePluginPortal();
  }
  dependencies {
    classpath("com.android.tools.build:gradle:9.5.3")
  }
}

tasks.register("hello") {
  doLast {
    println("Hello, World!");
  }
}

tasks.register("install-secrets") {
  val secretsFile = file("cell411/src/main/res/values/secrets.xml")
  val secretsTemplateFile = file("../docs/recovery-secrets.xml")

  if (!secretsFile.exists()) {
    secretsTemplateFile.copyTo(secretsFile)
    println("Secrets file installed.")
  }
}
fun dispProp(k: String, s: Boolean){
  val t : String;
  val v : String;
  if(s) {
    t="System";
    v=""+System.getProperty(k);
  } else {
    t="Project";
    v = ""+project.property(k);
  }
  println(String.format("%8s :: %20s => %s",t,k,v));
}
tasks.register("props") {
  doLast {
    dispProp("java.version",true);
    dispProp("android.enableJetifier",false);

  }
}
//tasks.named(":cell411:buildDependents").configure {
//  dependsOn("install-secrets")
//}
//
//tasks.named(":cell411:buildDependents").configure {
//  dependsOn("install-secrets")
//}
// Explicit opt-in legacy upload task; never part of normal build/test.
tasks.register<Exec>("uploadApk") {
  dependsOn(":cell411:assembleDebug")
  commandLine("scp", file("cell411/build/outputs/apk/debug/cell411-debug.apk").absolutePath,
    "dev:/opt/nginx/html/copblock/download/cell411-debug.apk")
}
