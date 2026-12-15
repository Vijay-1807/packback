export const kit = {
  id: "sample-av",
  name: "Event AV kit",
  reference: "AV-01",
  items: [
    { id: "mic", name: "Microphones", singular: "microphone", expected: 2, aliases: "microphones?|mics?|mikes?" },
    { id: "xlr", name: "XLR cables", singular: "XLR cable", expected: 2, aliases: "x\\s*l\\s*r(?: cables?)?" },
    { id: "mixer", name: "Mixer", singular: "mixer", expected: 1, aliases: "(?:audio )?mix(?:ers?)?" },
    { id: "hdmi", name: "HDMI cable", singular: "HDMI cable", expected: 1, aliases: "h\\s*d\\s*m\\s*i(?: cables?)?" },
    { id: "adapter", name: "Power adapter", singular: "power adapter", expected: 1, aliases: "(?:power )?adapt[eo]rs?" },
  ],
};
