# Compilador de la app de Android de Logbook (Trusted Web Activity). Lo usa «sudo ./logbook.sh apk» en el servidor.
# Trae JDK 17, Node 22, el SDK de Android (línea de comandos, build-tools y plataforma) y @bubblewrap/core.
FROM eclipse-temurin:17-jdk
RUN apt-get update && apt-get install -y --no-install-recommends curl unzip ca-certificates gnupg \
 && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*
ENV ANDROID_HOME=/opt/android-sdk JAVA_HOME=/opt/java/openjdk
RUN mkdir -p $ANDROID_HOME/cmdline-tools && cd /tmp \
 && curl -fsSLo herramientas.zip https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip \
 && unzip -q herramientas.zip -d $ANDROID_HOME/cmdline-tools && rm herramientas.zip \
 && mv $ANDROID_HOME/cmdline-tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
 && ln -s $ANDROID_HOME/cmdline-tools/latest/bin $ANDROID_HOME/bin
# La versión de build-tools debe coincidir con la que espera @bubblewrap/core (BUILD_TOOLS_VERSION)
RUN yes | $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --licenses > /dev/null \
 && $ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.1.0" > /dev/null
WORKDIR /compilador
COPY package.json compilar.mjs ./
RUN npm install --omit=dev --no-audit --no-fund
CMD ["node", "compilar.mjs"]
