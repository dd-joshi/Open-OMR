# OMR Scanner

Open `OMR_Scanner_V1_1.html` with its `styles.css` and `js` folder alongside it. No build, external scripts or account is needed. For local camera use, run `python -m http.server 8000` in this folder and visit `http://localhost:8000/OMR_Scanner_V1_1.html`. A hosted site needs HTTPS for camera access.

## Teacher workflow

1. Open **Blank sheet**, choose 1–40 questions, and press **Download sheet**. A4 portrait PDF is the default print format; PNG and JPG are also available. Print the whole panel or insert it below your questions. Keep all five squares and the small sheet code intact.
2. Fill the teacher's copy with one correct A–D answer for every question. In **Answer key**, start the camera or choose a photo. The question count and answers populate automatically.
3. Review the key. Blank, faint and multiple answers must be corrected before saving. Press **Save answer key**. The Answer key tab shows the saved totals; Scan papers shows which saved key is being used. The key is saved on this browser; storage restrictions fall back to this session.
4. Open **Scan papers**, then start the camera or upload a student photo. Matching sheets are graded at 1 mark per correct answer, with no negative marking. With **Read marks aloud** enabled, normal results speak just the score (for example, “7”); uncertain answers keep a review warning. Totals and scan numbers remain on screen.
5. **Auto scan next paper** starts enabled. After the score, slide the next paper into view and hold it still. The default quick scan needs at least three verified camera frames over 0.3 seconds. A visible paper or camera movement allows identical answers to score again. A change in clearly filled bubbles can also identify the next paper in the same position. **Scan settings** offers longer holds.
6. Use **Pause scanning** when writing near the answer grid or handling a graded paper. Resume before changing the next sheet. **Next paper** remains available to force a new attempt if the swap was not visible to the camera. With Auto scan next paper off, each camera result waits for Next paper. Choosing another photo starts a new scan directly.

Blank and multiple answers earn zero. Faint or erased marks show a review range and a spoken review warning. Check them manually before assigning a final score. Student names and results are not saved.

## Continuous scanning and its limits

Movement mode continues reading the five-marker panel after grading. It checks for a change in paper position, visible occlusion or a sustained change in answers. An unmoving sheet stays locked. The scanner can verify the next paper while the previous score is being spoken and announces it when the voice finishes. **Next paper** starts a fresh three-frame check immediately, including when a longer automatic hold is selected.

Motion is a trigger, not a student identity. Moving a graded sheet or passing a hand over the grid can start another scan of that same sheet once the view settles. A visible change of paper with exactly the same answers still starts a new attempt; a swap that looks identical and happens entirely between camera frames cannot be detected. Write away from the grid, pause auto while handling the same sheet, or use manual Next paper when you need deliberate control. The announced **Scan number** counts reading attempts rather than unique students.

The alternative **After the desk is clear** mode is more conservative about repeated announcements. Use a dark, contrasting desk or mat, start the camera, and press **Set empty view** once with all papers removed. After a result, remove the entire sheet and wait for **Desk clear** (at least 1.1 seconds over multiple observed frames) before adding the next. A hand, an obscured sheet, a light background, a brief gap or a changed desk image does not count as verified removal. Recalibrate if the camera orientation changes. This mode can stay locked when lighting or the background changes; use Next paper or set the empty desk again.

Both modes validate the five markers, question-count code, bubble layout and marks before grading. Invalid/mismatched sheets produce no marks announcement. Uncertain answers produce a review result. Background tabs do not process frames; returning to the tab discards partial motion and stability evidence rather than counting unseen time. The app requests [Screen Wake Lock](https://developer.chrome.com/docs/capabilities/web-apis/wake-lock) while the camera runs and releases it on stop; keep the screen on manually if the browser refuses it.

Test the actual printed sheet, lighting, phone and stand before a class. These controls do not guarantee that every physical paper change can be distinguished from handling the same paper.

## Interface

Saved-key totals appear only on Answer key. Scan papers has an explicit “Using saved answer key” label. Blank sheet has its own independent question count; changing it never changes the saved key. There is one navigation bar:

- **Answer key**: scan or upload a teacher sheet, or choose **Enter answers** to create a key manually. Review and save the answers.
- **Scan papers**: read student marks, with **Read marks aloud** and **Auto scan next paper** controls. Method, timing and optional empty-view setup are inside **Scan settings**. Results and answer details appear after a paper is read.
- **Blank sheet**: set the question count, preview the sheet and download an A4 portrait PDF or PNG/JPG.

The speaker and automatic-scan controls are available only on Scan papers. Scanning help stays collapsed below the active page.

The interface uses cream (`#F6F2EA`), warm white (`#FFFDF9`), navy (`#172033`) and burnt orange (`#A64B16`). Shared CSS colour tokens cover actions, focus, navigation, status and the camera outline.

## Landscape scanning and reading feedback

The scanner defaults to a wide camera view and requests a 16:9 rear-camera feed. On a phone, turn it sideways for camera and marks side by side. **Full screen** opens a focused scanning workstation and requests a landscape orientation lock where supported. Some browsers (including platforms that restrict orientation locking) require rotating the phone manually; the page remains usable in portrait. No CSS rotation or preview cropping is used.

Image recognition runs in a browser worker when available. The camera processes fresh video frames with one read in flight. On older browsers it polls for new frames. Processing time determines the allowed gap between verified observations on a slow device. Returning from a hidden tab discards partial stability evidence. A borderline answer that fluctuates on a steady sheet is flagged for review. [Video frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback)

Small bubbles, unreadable codes, blur and shadows retain strict rejection checks and now have specific guidance. **Trouble reading?** shows the image dimensions, last processing time and read stage for diagnosis. Use the current five-marker sheet, fill bubbles darkly, and move closer if prompted.

Marker detection uses regional paper brightness to keep a shadowed white area clear of the black marker mask. Bubble measurements use the original image and their local white background. This follows the regional-thresholding approach used for varying illumination. [OpenCV thresholding guidance](https://docs.opencv.org/4.x/d7/d4d/tutorial_py_thresholding.html)

The image-sampling core is adapted from the supplied working scanner: minimum-channel grayscale preserves coloured ink, and local-background sampling measures filled bubbles. Sampling distances are scaled to the generated sheet's bubble radius, with a wider white halo for camera blur. Five-marker geometry, the count code, rotation support, quality checks and continuous-scan modes remain in their existing modules.

## Sheet format

The new v2 format uses four corner squares and a fifth square off centre on one edge. The fifth square identifies orientation; the detector handles arbitrary in-plane rotation and moderate perspective distortion. Keep the camera roughly parallel to a flat sheet and all bubbles visible.

The small binary strip includes the question count and its inverse, with fixed format bits. This avoids guessing the count from filled answers and rejects damaged codes. It must remain unchanged. The original four-marker, ten-question layout is a different format and is not supported by the new detector. Download the new sheet for the key and students.

A4 PDFs are portrait vector pages at 210 × 297 mm, with at least 10 mm margins. The landscape answer panel is centred on the page and keeps the same scanner geometry. The PDF preview shows the full portrait page. Print at actual size without cropping. PNG/JPG exports are 2400 × 1720 pixels. Use dark, fully filled bubbles and even lighting. Resolution, blur, shadows and severe tilt can require another scan. Synthetic and browser fixtures are regression checks; a real printed-sheet camera trial is still needed on the intended phones and printers.

## Modules

| File | Responsibility |
| --- | --- |
| `js/layout.js` | Question limit, shared sheet coordinates and count code |
| `js/omr-core.js` | Grayscale, interpolation, ring confidence and fill sampling adapted from the working scanner |
| `js/omr.js` | Five-marker detection, rotation/perspective mapping, mark classification and grading; also usable from Node |
| `js/sheet.js` | Blank-sheet preview and PDF/PNG/JPG download |
| `js/pdf-export.js` | Offline vector A4 portrait PDF serialization |
| `js/frame-processor.js`, `js/scan-worker.js` | Background image processing with a local-file fallback |
| `js/scan-cycle.js` | Motion triggering, pixel comparison, panel masking and optional verified-empty-desk state machine |
| `js/app.js` | Key review, local persistence, scan modes, camera lifecycle, photo loading and speech |
| `styles.css` | Responsive page styles |

The grid has four groups of up to ten rows. The engine, controller and editor use the detected question count rather than a fixed ten-question key. Supporting more than 40 requires revising the shared layout, count-code capacity and sheet version together.

## Verification

Run `node tests/omr.test.cjs` for geometry/count/scoring regression tests without dependencies.

Run `node tests/scan-cycle.test.cjs` and `node tests/motion-cycle.test.cjs` for clear-desk and motion state checks. `tests/continuous.test.cjs` uses a browser MediaStream from generated paper images to exercise both continuous modes, equal scores, direct swaps, pause/resume, uncertain marks and screen wake lock cleanup. It uses the same browser environment variables as the test below.

`tests/browser.test.cjs` additionally exercises downloads, scanned keys, saved totals, student grades, speech requests, rotations, live video capture, errors and mobile layout. It needs `playwright-core`, a Chromium installation and the local server. Set `OMR_CHROMIUM` to a browser executable and, if the package is installed outside this folder, `OMR_PLAYWRIGHT` to its module directory. Then run `node tests/browser.test.cjs`. Browser screenshots and sample downloads go into the operating system's temporary folder.

Additional checks: `node tests/pdf-export.test.cjs` validates the vector PDF structure; `tests/landscape-pdf.test.cjs` checks fullscreen, scope separation and actual PDF downloads. `tests/slow-camera.test.cjs` reproduces the formerly endless stable-frame wait with ~950 ms frame intervals and verifies that borderline marks complete as review. `tests/recognition-quality.test.cjs` checks clear, blurred and distant views of the actual exported sheet, including helpful refusals when image quality is insufficient. Run browser checks with the same environment variables above; set `OMR_TEST_NO_WORKER=1` for the fallback path.
