# ParishLife walkthrough videos

This branch holds only the ParishLife videos. There's no code here. The videos come as one zip, ParishLife-walkthrough-videos.zip (892 MB). GitHub refuses files over 100 MB, so the zip is cut into ten parts, `ParishLife-walkthrough-videos.zip.part-aa` to `part-aj`.

## Get the zip back

Download all ten parts into one folder, then join them in order.

macOS or Linux:

```bash
cat ParishLife-walkthrough-videos.zip.part-* > ParishLife-walkthrough-videos.zip
```

Windows (Command Prompt):

```bat
copy /b ParishLife-walkthrough-videos.zip.part-aa + ParishLife-walkthrough-videos.zip.part-ab + ParishLife-walkthrough-videos.zip.part-ac + ParishLife-walkthrough-videos.zip.part-ad + ParishLife-walkthrough-videos.zip.part-ae + ParishLife-walkthrough-videos.zip.part-af + ParishLife-walkthrough-videos.zip.part-ag + ParishLife-walkthrough-videos.zip.part-ah + ParishLife-walkthrough-videos.zip.part-ai + ParishLife-walkthrough-videos.zip.part-aj ParishLife-walkthrough-videos.zip
```

To check the joined zip is complete, compare its SHA-256 with this value:

```
fa96a6984e3f8cc4464b8103f2949c3d7931b905df48cb290576474e3d8abc41
```

Run `shasum -a 256 ParishLife-walkthrough-videos.zip` on macOS, or `certutil -hashfile ParishLife-walkthrough-videos.zip SHA256` on Windows.

## What's inside

- **English** and **Arabic**: the eight walkthrough films, 0 to 7:
  - 0 Overview
  - 1 Find your parish
  - 2 Set up a new parish
  - 3 Run your parish office
  - 4 Parish life
  - 5 Money
  - 6 Member portal
  - 7 Diocese
- **Full films**: films 0 to 7 joined into one long film, in English and in Arabic.
- **Updated explainers**: the two-minute explainer, remade in December 2026, in English and in Arabic.
- **Original explainers (October)**: the first explainers, kept for comparison.
