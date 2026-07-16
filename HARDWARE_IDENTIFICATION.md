# ADT Command 7" — hardware identification & reverse-engineering plan

> Goal: identify the panel's real compute platform (SoC, RAM, storage, Wi-Fi,
> OS, debug interfaces) **non-destructively**, decide whether the original board
> can run the Spotify controller, and preserve the factory firmware before any
> write. Nothing in Phase 0–3 modifies the device.

---

## 0. What we already know (and what it implies)

| Fact | Source | Implication |
|------|--------|-------------|
| Panel is the **ADT Command 7"**, model **ADT7AIO** | ADT/Resideo docs | It's the ADT-branded **Resideo ProSeries AIO7** (sibling of `PROA7`/`PROA7PLUS`). Their teardowns/firmware are the best reference. |
| FCC ID family **`CFS8DL-GRIPAIO7A/B`** ("GRIP AIO 7") | FCC filings | Grantee `CFS` = **Ademco/Resideo/Honeywell**. FCC "internal photos" exhibits for this ID are a free teardown — get them (Phase 1). |
| Visible module **`CFS8DLMWZFM`** | your photo | A Resideo **internal multi-radio transceiver module**, *not* the main SoC — matches your read. The application processor is a separate chip on the main PCB. |
| Powered from **+9V / GND**, 3.6V Li-ion backup removed | your inspection | Correct: the panel runs from the 9V input; the cell is only for AC-loss ride-through. Bench-power it from a **current-limited 9V supply** and watch inrush. |
| **UL-listed life-safety/security panel** | product class | ⚠️ Expect **secure boot + signed firmware + tamper handling**. This is the single most important fact — see §6. |

**Set expectations now:** panels in this class are locked far harder than a
generic Android tablet. Plan for the realistic outcome that the *original board*
will not run custom code, and that the win is **reusing the enclosure + 7"
LCD + touch panel** with a new controller board. The web app in this repo is
built to make either outcome work.

---

## 1. Phase 1 — free desk research (no tools, do this first)

1. **FCC internal photos.**
   - Your exact panel `CFS8DL-GRIPAIO7A` has its **Internal Photos, Block
     Diagram and Schematics marked LONG-TERM CONFIDENTIAL** — they are *not*
     publicly viewable. (External photos and manuals are public.)
   - **Use the sibling grant instead:** the Resideo `PROA7` (`CFS8DL-GRIPAIO7B`)
     **Internal Photos ARE public** (same board family). Direct link:
     <https://fccid.io/CFS8DL-GRIPAIO7B/Internal-Photos/Internal-Photos-20200716-v1-PROA7-Series-EXHIBIT-4-2-Internal-Photos-4818592>
     Download it, zoom into the big BGA (SoC), the DRAM, and the SPI/eMMC to read
     part numbers before you ever open your unit. (Block diagram/schematics are
     confidential on this grant too.)
2. **Cross-reference the ProSeries.** Anything true of `PROA7PLUS` internals is
   almost certainly true here. Search teardown forums (rickmakes, IPVM,
   hobbyist alarm forums, r/homedefense, r/AlarmPanels).
3. **Decode the radio module.** `CFS8DLMWZFM` — capture its exact silkscreen and
   any secondary FCC/IC IDs; identify band(s) (SiX 2.4 GHz, PowerG 915 MHz, Wi-Fi,
   Z-Wave). This tells you what the panel talks to, but it's **not** your compute
   target — don't chase it for the Spotify build.
4. **Regulatory label.** Photograph the rear label: model, FCC/IC, input rating,
   date code, hardware rev. Record it in the log (§7).

Deliverable: a folder of FCC exhibits + a one-page "suspected BOM" (SoC, RAM,
flash, Wi-Fi part numbers as best you can read them).

---

## 2. Phase 2 — safe teardown & chip markings

Work on an **ESD mat**, panel **unpowered and unplugged**.

1. **Photograph every step** (reassembly insurance) at high resolution.
2. Separate the **display/touch assembly** from the **main PCB**. Note the
   display interface connector — most 7" panels use **LVDS** or **MIPI-DSI** for
   the LCD and **I²C** (or USB-HID) for the capacitive touch. Photograph the
   ribbon, connector pinout silk, and any controller IC on the display flex
   (e.g. a Goodix/FocalTech/Ilitek touch controller — write down the part).
3. Read and record the markings on:
   - **Main SoC / application processor** (the biggest BGA, often under a shield
     or heatsink — the shield lifts off). Likely an ARM Cortex-A class part.
   - **DRAM** (marking → density → RAM size).
   - **Flash/eMMC** (SPI-NOR SOIC-8/16, or an eMMC BGA → storage size).
   - **Wi-Fi/BT** chip (may be inside the radio can or a separate module).
   - **PMIC**, and any **USB** pads/connector.
4. For each unknown, decode the part number from the manufacturer datasheet.

Deliverable: confirmed **SoC family, RAM size, storage size, storage type,
Wi-Fi chipset, display bus, touch controller**. Only *now* do you actually know
the platform — do **not** assume a spec before this step.

---

## 3. Phase 3 — find the debug/boot interfaces (still read-only)

The order of value: **UART console → USB → JTAG/SWD → storage pinout**.

1. **UART (highest value).** Look for a 3–4 pad header or test points labeled
   `TX/RX/GND` or `J?`. Use a **3.3V USB-UART** adapter, `TX↔RX` crossed, common
   ground, **do not connect Vcc**. Sweep common bauds (115200, then 921600,
   57600). Capture the **boot log**: it reveals the SoC, bootloader (U-Boot?
   secure boot state?), kernel (Linux banner? Android init? RTOS?), partition
   layout, and whether a shell is offered (usually not, on a locked panel).
   - Use a **logic analyzer / scope** first to find the idle-high TX line and its
     baud before committing the adapter.
2. **USB.** If there's a USB port/pads, enumerate on a host (`dmesg` / `lsusb`,
   or `adb devices` if it's Android). A silent device tells you little; an ADB or
   fastboot response tells you a lot.
3. **JTAG/SWD.** Identify with a JTAGulator or a scan tool. Often fused off on
   production security hardware — confirm before relying on it.
4. **Storage.** Locate the SPI-NOR/eMMC. Note pads for an in-circuit clip
   (SOIC-8) or eMMC test points. **Reading** it (Phase 4) is what preserves the
   firmware.

**Rule for this phase: observe only.** No `saveenv`, no `fw_setenv`, no writes,
no factory-reset combos. You are mapping, not modifying.

---

## 4. Phase 4 — preserve the factory firmware (do BEFORE any write)

This is the irreversibility firewall. **Get a full image first.**

1. **SPI-NOR:** power off, clip a **SOIC-8** test clip, dump with `flashrom`
   (e.g. CH341A programmer). Take **three** reads and confirm they're
   **byte-identical** (`sha256sum`) before trusting the dump.
2. **eMMC:** harder — either a UART/USB path that exposes raw MMC, or an in-
   circuit eMMC reader on the clock/cmd/data test points. Same rule: verify by
   re-reading.
3. Store `factory.bin` + its SHA-256 in **two** places, plus a written note of
   the programmer, clip, voltage, and date. Label the physical chip's pin-1.
4. Only after a verified, restorable image exists should you *consider* any
   write, unlock, or root attempt.

---

## 5. Phase 5 — network behavior (black-box, powered, no teardown needed)

Useful even if the board stays locked — it tells you what the panel does on
Wi-Fi and whether it's a usable host at all.

1. Put it on an **isolated VLAN / lab SSID** with no path to the real alarm
   backend (you don't want it phoning ADT during experiments).
2. Capture with a **span port / `tcpdump`**: DHCP fingerprint (often reveals OS),
   DNS lookups (which cloud endpoints), TLS SNI, NTP, mDNS/SSDP service adverts.
3. `nmap -sV` the panel: open ports hint at the OS and any dev/debug services.
4. The DHCP vendor class + open-port signature frequently identifies "embedded
   Linux vs Android vs RTOS" before you've read a single chip.

---

## 6. The decision gate: original board vs. reuse the shell

After Phases 1–5 you'll land in one of three buckets:

- **(A) Locked embedded-Linux/RTOS, secure boot on, no shell** — *most likely.*
  You will **not** run the Spotify app on the original board without a
  bootloader/kernel exploit. Don't fight it. → go to **Reuse path**.
- **(B) Android with ADB/USB-debug reachable** — best case. You may be able to
  sideload the app as a WebView/TWA APK (README §4). Verify Play-less sideload
  and that the launcher can be replaced or overlaid.
- **(C) Something openly hackable (root shell / unsigned boot)** — rare for this
  class; if so, you can serve the PWA from the panel's own browser/WebView.

### Reuse path (recommended default)
Keep the **ADT enclosure + 7" LCD + touch digitizer**; replace the mainboard:
- Identify the LCD bus from Phase 2. LVDS → an LVDS driver board matched to the
  panel's timing/resolution; MIPI-DSI → a Pi/compatible DSI setup.
- Wire the touch controller (I²C or USB-HID) to the new controller.
- Drop in a **Raspberry Pi** (or similar), boot to Chromium **kiosk** pointed at
  this app (README §4). Reuse the **+9V** rail via a 9V→5V buck for the Pi if
  convenient, or feed the Pi directly.
- Result: original look and touchscreen, fully open software, this controller
  running fullscreen.

Either way, **the web app in this repo is the payload** — it doesn't care which
bucket you end up in.

---

## 6b. "How do we get firmware onto it?" — flashing method by SoC

**There is no single answer until you know the main SoC**, because the load
mechanism is vendor-specific. The UART boot log (Phase 3) or the chip marking
(Phase 2 / the public PROA7 internal photos) tells you which branch you're on.
Reference analog: a teardown of a sibling Resideo device (a ProSeries-era
thermostat) found it boots from **SPI-NOR** and the flash was **dumpable with an
FT2232H clip while powered off** — Resideo leans on SPI-NOR + a separate MPU, so
expect a SPI-NOR (and possibly eMMC) as the write target here.

Once the SoC is known, the recovery/download-mode + tool is:

| SoC vendor (from marking / boot log) | Low-level load mode | Host tool |
|---|---|---|
| **NXP i.MX 6/7/8** | Serial Download Protocol (boot pin/fuse) | `uuu` (mfgtools) / `imx-usb-loader` |
| **Rockchip** (RK32xx/33xx/PX30) | **MaskROM** mode | `rkdeveloptool`, `upgrade_tool` |
| **Allwinner** (Axx) | **FEL** mode | `sunxi-fel` |
| **Qualcomm** | **EDL** (9008) | `edl` / QFIL + a signed loader (usually blocked) |
| **Amlogic** | USB Burning Mode | `aml-flash` / USB Burning Tool |
| **Bare SPI-NOR, no fancy SoC loader** | n/a — clip the chip | `flashrom` + CH341A/Tigard |
| **eMMC-based** | in-system programming pads | eMMC reader, or `dd` if you get a shell |

**The universal, safe sequence regardless of branch:**

1. **Read the SoC marking** (or UART banner) → pick the row above.
2. **DUMP FIRST (Phase 4).** Pull a full, hash-verified image of every flash
   (SPI-NOR always; eMMC if present) *before* any write. This is your undo.
3. **Try the vendor download mode** (or a SPI clip) to confirm you can *read*
   over it. If read works, write will too.
4. **The wall you will likely hit: secure boot.** Even with a working load mode,
   an i.MX HAB / Rockchip / Qualcomm secure-boot fuse means the SoC will
   **refuse to run an unsigned image**. You can often still *dump* and *analyze*,
   but not *boot your own code*, without a signing key or a boot-ROM exploit.
   Check for secure-boot messages in the UART log before investing effort.
5. **If secure boot is on and you have no exploit → stop; use the Reuse path
   (§6).** That is not a failure; it's the normal outcome for UL-listed panels
   and it still gets you the original screen running this app.

**What "getting the app onto it" actually means per bucket:**
- Bucket **B (Android, ADB reachable):** you don't reflash firmware at all —
  `adb install your-webview.apk` and set it as the home/kiosk app. Easiest win.
- Bucket **C (open Linux shell):** copy this repo to the panel, run a tiny static
  server on `127.0.0.1`, point its browser/WebView at it. No reflash needed.
- Bucket **A (locked):** don't flash the original board — **Reuse path (§6)**:
  the app runs on a Pi driving the panel's own LCD + touch.

---

## 7. Reverse-engineering log (fill this in)

```
Panel model / HW rev:
Rear-label FCC / IC / date code:
Main SoC marking → identified part / family:
DRAM marking → size:
Flash type + marking → size:
Wi-Fi/BT part:
Display bus (LVDS/MIPI) + resolution + connector:
Touch controller part + interface (I2C/USB):
UART: pads found? baud? boot log OS = (Linux / Android / RTOS / unknown):
Secure boot observed? (bootloader messages):
USB behavior (adb/fastboot/none):
JTAG/SWD present & enabled?:
Firmware dump taken? method / SHA-256 / stored where:
Network: DHCP vendor class / cloud endpoints / open ports:
DECISION → (A locked / B android / C open) → plan:
```

---

## 8. Safety & non-destructive checklist

- [ ] Bench-power from a **current-limited 9V** supply; watch first-power current.
- [ ] ESD mat + strap during any teardown.
- [ ] UART/USB-UART at **3.3V**, **never** connect the adapter's Vcc; ground first.
- [ ] **No writes** until a **verified** firmware dump exists (Phase 4).
- [ ] No factory-reset / key combos during mapping (may trip tamper or wipe).
- [ ] Keep it off the real alarm network; use an isolated lab SSID/VLAN.
- [ ] Photograph before every disassembly step.
- [ ] Log every action in §7 so any step is reversible on paper.

> Reminder: this is your own hardware and a legitimate repurpose. Keep the work
> non-destructive and firmware-preserving so the panel can always be restored to
> factory if you change your mind.
