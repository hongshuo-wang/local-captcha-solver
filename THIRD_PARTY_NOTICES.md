# Third-Party Notices

The project license is [AGPL-3.0-only](LICENSE). For portions carried forward
from the MIT-licensed project at `856f339`, see the [original copyright and
permission notice](third_party/project-MIT.txt). Third-party components retain
their respective licenses.

## Included in the extension

| Component | Pinned source | Use | License source |
| --- | --- | --- | --- |
| [Phosphor Icons](https://github.com/phosphor-icons/core) | `@phosphor-icons/core@2.1.1`, regular SVG assets | Guidance, project, and support navigation icons in `src/ui/icons`; bundled locally with the extension | MIT: `public/icons/phosphor-LICENSE.txt` in source, `icons/phosphor-LICENSE.txt` in the extension |
| [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) | `v3.7.0`, commit [`b03f46425e8ff4442b268ce449e3eef758146cd4`](https://github.com/PaddlePaddle/PaddleOCR/tree/b03f46425e8ff4442b268ce449e3eef758146cd4) | Initialization checkpoint for the project-trained `public/models/captcha-ctc.onnx`; full lineage is recorded in [`third_party/captcha-ctc-model-NOTICE.md`](third_party/captcha-ctc-model-NOTICE.md) | [Apache License 2.0](https://github.com/PaddlePaddle/PaddleOCR/blob/b03f46425e8ff4442b268ce449e3eef758146cd4/LICENSE) |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime/tree/8f0278c77bf44b0cc83c098c6c722b92a36ac4b5) | `onnxruntime-web@1.27.0` | Browser runtime, WASM and loader | [MIT license](third_party/onnxruntime-LICENSE.txt) and [third-party notices](third_party/onnxruntime-ThirdPartyNotices.txt) |
| [noble-hashes](https://github.com/paulmillr/noble-hashes) | `@noble/hashes@2.2.0` | SHA-256 fallback for insecure HTTP pages where Web Crypto is unavailable | [MIT license](third_party/noble-hashes-LICENSE.txt) |
| [WXT](https://github.com/wxt-dev/wxt/tree/1e841ebad74e5fd888f76c679aa61941c1ec982f) | `wxt@0.21.2`, `@wxt-dev/browser@0.2.2` | Extension runtime helpers and browser API adapter | [MIT license](third_party/wxt-LICENSE.txt) |

## Training and benchmark development dependencies

| Component | Pinned source | Use | License source |
| --- | --- | --- | --- |
| [DejaVu Fonts](https://dejavu-fonts.github.io/) | `dejavu-fonts-ttf@2.37.3` | Fixed TTF faces used only for deterministic generated training and benchmark images; not shipped in the extension | Installed package `LICENSE`; Bitstream Vera and Arev notices reproduced below |
| [Kalam](https://github.com/google/fonts/tree/main/ofl/kalam) | `@fontsource/kalam@5.3.0`, weights 400 and 700 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Patrick Hand](https://github.com/google/fonts/tree/main/ofl/patrickhand) | `@fontsource/patrick-hand@5.3.0`, weight 400 | Fixed WOFF2 face used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Special Elite](https://github.com/google/fonts/tree/main/apache/specialelite) | `@fontsource/special-elite@5.3.0`, weight 400 | Fixed WOFF2 face used only for deterministic generated training images; not shipped in the extension | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0); attribution below |
| [Rajdhani](https://github.com/google/fonts/tree/main/ofl/rajdhani) | `@fontsource/rajdhani@5.3.0`, weights 300 and 700 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Josefin Sans](https://github.com/google/fonts/tree/main/ofl/josefinsans) | `@fontsource/josefin-sans@5.3.0`, weights 300 and 700 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Saira Stencil One](https://github.com/google/fonts/tree/main/ofl/sairstencilone) | `@fontsource/saira-stencil-one@5.3.0`, weight 400 | Fixed WOFF2 face used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Chakra Petch](https://github.com/google/fonts/tree/main/ofl/chakrapetch) | `@fontsource/chakra-petch@5.3.0`, weights 300 and 700 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Orbitron](https://github.com/google/fonts/tree/main/ofl/orbitron) | `@fontsource/orbitron@5.3.0`, weights 400 and 900 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Barlow Condensed](https://github.com/google/fonts/tree/main/ofl/barlowcondensed) | `@fontsource/barlow-condensed@5.3.0`, weights 100 and 900 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Archivo Black](https://github.com/google/fonts/tree/main/ofl/archivoblack) | `@fontsource/archivo-black@5.3.0`, weights 400 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Anton](https://github.com/google/fonts/tree/main/ofl/anton) | `@fontsource/anton@5.3.0`, weights 400 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Oswald](https://github.com/google/fonts/tree/main/ofl/oswald) | `@fontsource/oswald@5.3.0`, weights 200 and 700 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Bebas Neue](https://github.com/google/fonts/tree/main/ofl/bebasneue) | `@fontsource/bebas-neue@5.3.0`, weights 400 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Unbounded](https://github.com/google/fonts/tree/main/ofl/unbounded) | `@fontsource/unbounded@5.3.0`, weights 200 and 900 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Big Shoulders Stencil](https://github.com/google/fonts/tree/main/ofl/bigshouldersstencil) | `@fontsource/big-shoulders-stencil@5.3.0`, weights 100 and 900 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Silkscreen](https://github.com/google/fonts/tree/main/ofl/silkscreen) | `@fontsource/silkscreen@5.3.0`, weights 400 and 700 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Press Start 2P](https://github.com/google/fonts/tree/main/ofl/pressstart2p) | `@fontsource/press-start-2p@5.3.0`, weights 400 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [VT323](https://github.com/google/fonts/tree/main/ofl/vt323) | `@fontsource/vt323@5.3.0`, weights 400 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Monoton](https://github.com/google/fonts/tree/main/ofl/monoton) | `@fontsource/monoton@5.3.0`, weights 400 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Bungee](https://github.com/google/fonts/tree/main/ofl/bungee) | `@fontsource/bungee@5.3.0`, weights 400 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |
| [Tourney](https://github.com/google/fonts/tree/main/ofl/tourney) | `@fontsource/tourney@5.3.0`, weights 100 and 900 | Fixed WOFF2 faces used only for deterministic generated training images; not shipped in the extension | [SIL OFL 1.1](https://openfontlicense.org); attribution below |

## DejaVu font license notices

Fonts are (c) Bitstream. DejaVu changes are in public domain. Glyphs imported
from Arev fonts are (c) Tavmjong Bah.

### Bitstream Vera Fonts Copyright

Copyright (c) 2003 by Bitstream, Inc. All Rights Reserved. Bitstream Vera is
a trademark of Bitstream, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of the fonts accompanying this license ("Fonts") and associated documentation
files (the "Font Software"), to reproduce and distribute the Font Software,
including without limitation the rights to use, copy, merge, publish,
distribute, and/or sell copies of the Font Software, and to permit persons to
whom the Font Software is furnished to do so, subject to the following
conditions:

The above copyright and trademark notices and this permission notice shall be
included in all copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular the
designs of glyphs or characters in the Fonts may be modified and additional
glyphs or characters may be added to the Fonts, only if the fonts are renamed
to names not containing either the words "Bitstream" or the word "Vera".

This License becomes null and void to the extent applicable to Fonts or Font
Software that has been modified and is distributed under the "Bitstream Vera"
names.

The Font Software may be sold as part of a larger software package but no copy
of one or more of the Font Software typefaces may be sold by itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL BITSTREAM OR THE GNOME FOUNDATION
BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY GENERAL,
SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF THE USE OR INABILITY TO
USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE FONT SOFTWARE.

Except as contained in this notice, the names of Gnome, the Gnome Foundation,
and Bitstream Inc., shall not be used in advertising or otherwise to promote
the sale, use or other dealings in this Font Software without prior written
authorization from the Gnome Foundation or Bitstream Inc., respectively. For
further information, contact: fonts at gnome dot org.

### Arev Fonts Copyright

Copyright (c) 2006 by Tavmjong Bah. All Rights Reserved.

Permission is hereby granted, free of charge, to any person obtaining a copy
of the fonts accompanying this license ("Fonts") and associated documentation
files (the "Font Software"), to reproduce and distribute the modifications to
the Bitstream Vera Font Software, including without limitation the rights to
use, copy, merge, publish, distribute, and/or sell copies of the Font Software,
and to permit persons to whom the Font Software is furnished to do so, subject
to the following conditions:

The above copyright and trademark notices and this permission notice shall be
included in all copies of one or more of the Font Software typefaces.

The Font Software may be modified, altered, or added to, and in particular the
designs of glyphs or characters in the Fonts may be modified and additional
glyphs or characters may be added to the Fonts, only if the fonts are renamed
to names not containing either the words "Tavmjong Bah" or the word "Arev".

This License becomes null and void to the extent applicable to Fonts or Font
Software that has been modified and is distributed under the "Tavmjong Bah
Arev" names.

The Font Software may be sold as part of a larger software package but no copy
of one or more of the Font Software typefaces may be sold by itself.

THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT,
TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL TAVMJONG BAH BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY GENERAL, SPECIAL, INDIRECT,
INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT
OR OTHERWISE, ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE FONT
SOFTWARE OR FROM OTHER DEALINGS IN THE FONT SOFTWARE.

Except as contained in this notice, the name of Tavmjong Bah shall not be used
in advertising or otherwise to promote the sale, use or other dealings in this
Font Software without prior written authorization from Tavmjong Bah. For
further information, contact: tavmjong at free dot fr.

## SIL Open Font License 1.1 notices

The training fonts are installed as `@fontsource` development dependencies and are not shipped in
the extension. The notice is reproduced here because the font software is redistributed with the
repository's development dependencies.

### Rajdhani

Copyright (c) 2014 Indian Type Foundry (info@indiantypefoundry.com)

### Kalam

Copyright (c) 2014 Indian Type Foundry (info@indiantypefoundry.com)

### Patrick Hand

Copyright (c) 2010-2012 Patrick Wagesreiter (mail@patrickwagesreiter.at)

### Josefin Sans

Copyright 2010 The Josefin Sans Project Authors (https://github.com/ThomasJockin/JosefinSansFont-master),
with Reserved Font Name "Josefin Sans".

### Saira Stencil One

Copyright 2019 The Saira Stencil Project Authors (https://github.com/Omnibus-Type/Saira)

### Chakra Petch

Copyright 2018 The Chakra Petch Project Authors (https://github.com/m4rc1e/Chakra-Petch.git)

### Orbitron

Copyright 2018 The Orbitron Project Authors (https://github.com/theleagueof/orbitron)

### Barlow Condensed

Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)

### Archivo Black

Copyright 2017 The Archivo Black Project Authors (https://github.com/Omnibus-Type/ArchivoBlack)

### Anton

Copyright 2020 The Anton Project Authors (https://github.com/googlefonts/AntonFont.git)

### Oswald

Copyright 2016 The Oswald Project Authors (https://github.com/googlefonts/OswaldFont)

### Bebas Neue

Copyright 2019 The Bebas Neue Project Authors (https://github.com/dharmatype/Bebas-Neue)

### Unbounded

Copyright 2022 The Unbounded Project Authors (https://github.com/googlefonts/unbounded)

### Big Shoulders Stencil

Copyright 2019 The Big Shoulders Project Authors (https://github.com/xotypeco/big_shoulders)

### Silkscreen

Copyright 2001 The Silkscreen Project Authors (https://github.com/googlefonts/silkscreen)

### Press Start 2P

Copyright 2012 The Press Start 2P Project Authors (cody@zone38.net), with Reserved Font Name "Press Start 2P"

### VT323

Copyright 2011, The VT323 Project Authors (peter.hull@oikoi.com)

### Monoton

Copyright (c) 2011, Vernon Adams (vern@newtypography.co.uk) with Reserved Font Name 'Monoton'. All rights reserved.

### Bungee

Copyright 2023 The Bungee Project Authors (https://github.com/djrrb/Bungee)

### Tourney

Copyright 2020 The Tourney Project Authors (https://github.com/Etcetera-Type-Co/Tourney)

### SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007

SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

## Apache License 2.0 notices

### Special Elite

Copyright (c) 2010 by Brian J. Bonislawsky DBA Astigmatic (AOETI). All rights reserved. Available
under the Apache 2.0 licence. http://www.apache.org/licenses/LICENSE-2.0.html

Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright (c) 2010 by Brian J. Bonislawsky DBA Astigmatic (AOETI). All rights reserved. Available under the Apache 2.0 licence. http://www.apache.org/licenses/LICENSE-2.0.html

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

## MIT license notices

### ONNX Runtime

MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### noble-hashes

MIT License

Copyright (c) 2022 Paul Miller (paulmillr.com)

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
