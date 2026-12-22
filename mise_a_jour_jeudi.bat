@echo off
chcp 65001 >nul
cd /d "%~dp0"

REM Quota gratuit VynnAI : 500 appels/mois.
REM 125 = 500 / 4 semaines (mets 100 si le mois a 5 jeudis).
set VYNN_MAX=125

echo ==================================================
echo   MISE A JOUR HEBDOMADAIRE - MATCH PRICE (%date% %time%)
echo ==================================================

echo.
echo [1/5] Robot IGA...
node robot_iga.js

echo.
echo [2/5] Robot Metro / Super C...
node robot_metro_superc.js

echo.
echo [3/5] Regroupement local (UPC + doublons)...
node regrouper_ia.js --local

echo.
echo [4/5] Mise a jour des coupes de viandes (prix/kg et /100g)...
node regrouper_ia.js --viandes

echo.
echo [5/5] Import VynnAI (Maxi, Provigo, Walmart - max %VYNN_MAX% appels)...
if "%VYNN_API_KEY%"=="" (
    echo [ATTENTION] VYNN_API_KEY n'est pas definie dans ce terminal.
    echo Tape d'abord : setx VYNN_API_KEY "ta_cle" puis rouvre le terminal.
    echo Etape VynnAI ignoree pour cette fois.
) else (
    node importer_vynn.js --max %VYNN_MAX%
)

REM Optionnel (quand tu ajoutes beaucoup de nouveaux produits) :
REM node regrouper_ia.js --par-marque

echo.
echo ==================================================
echo   TERMINE !
echo ==================================================
pause