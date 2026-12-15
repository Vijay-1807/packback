$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$inputAudio = [System.IO.MemoryStream]::new()
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new(
  [System.Globalization.CultureInfo]::GetCultureInfo('en-US')
)
try {
  [Console]::OpenStandardInput().CopyTo($inputAudio)
  $inputAudio.Position = 0
  $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $engine.SetInputToWaveStream($inputAudio)
  $result = $engine.Recognize()
  $transcript = if ($result) { $result.Text } else { '' }
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  [Console]::WriteLine(($transcript | ConvertTo-Json -Compress))
} finally {
  $engine.Dispose()
  $inputAudio.Dispose()
}
