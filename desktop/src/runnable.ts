// What Windows might run when asked to "open" it. Kept apart from files.ts so it can be tested.
import path from "node:path";

const RUNNABLE = new Set(
  (
    "exe com bat cmd ps1 psm1 psd1 ps1xml psc1 vbs vbe vb js jse mjs cjs wsf wsh ws sct msi msp mst msc msix msixbundle appx appxbundle appinstaller " +
    "lnk scr pif cpl hta jar jnlp py pyw pyc pyz pyzw sh bash zsh pl rb php tcl ahk au3 reg inf ins isp url website application appref-ms " +
    "gadget msh msh1 msh2 chm hlp scf settingcontent-ms library-ms search-ms searchconnector-ms desktop diagcab iso img vhd vhdx " +
    "xll xlam xlsm xltm docm dotm pptm ppam dll ocx sys drv ade adp mde accde crt cer der job xbap theme themepack deskthemepack wsb " +
    "ps2 psc2 msu vsix ppkg shb shs xnk"
  ).split(" "),
);

export function isRunnable(file: string): boolean {
  // Windows drops trailing dots and spaces from a name: "a.exe." is "a.exe".
  const name = path.win32.basename(file).replace(/[. ]+$/, "").toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot >= 0 && RUNNABLE.has(name.slice(dot + 1));
}
