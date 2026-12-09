@echo off
setlocal
set "ROOT=%~dp0..\..\"
set "GW=%ROOT%android\gradlew.bat"
del /q "%ROOT%build-probe.log" "%ROOT%build-probe.done" 2>nul
cd /d "%ROOT%android" || (>"%ROOT%build-probe.done" echo CD_FAILED& exit /b 1)
if not defined JAVA_HOME if exist "C:\Program Files\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
>"%ROOT%build-probe.log" echo START=%DATE% %TIME%
>>"%ROOT%build-probe.log" echo SCRIPT=v2-abs-gradlew
>>"%ROOT%build-probe.log" echo CWD=%CD%
>>"%ROOT%build-probe.log" echo JAVA_HOME=%JAVA_HOME%
>>"%ROOT%build-probe.log" echo NoDefaultCurrentDirectoryInExePath=%NoDefaultCurrentDirectoryInExePath%
>>"%ROOT%build-probe.log" echo GW=%GW%
if not exist "%GW%" (>>"%ROOT%build-probe.log" echo GRADLEW_MISSING& >"%ROOT%build-probe.done" echo EXIT=GRADLEW_MISSING& exit /b 1)
call "%GW%" --no-daemon :app:assembleRelease >>"%ROOT%build-probe.log" 2>&1
set "RC=%ERRORLEVEL%"
>>"%ROOT%build-probe.log" echo END=%DATE% %TIME%
>"%ROOT%build-probe.done" echo EXIT=%RC%
endlocal
