Pod::Spec.new do |s|
  s.name           = 'TransactionCapture'
  s.version        = '1.0.0'
  s.summary        = 'Queue of payments captured by the Log Card Payment shortcut'
  s.description    = 'Reads the payments the app intent queued so JS can turn them into transactions to review.'
  s.author         = ''
  s.homepage       = 'https://example.invalid'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
