require 'json'

Pod::Spec.new do |s|
  s.name           = 'VennettWidgetsBridge'
  s.version        = '1.0.0'
  s.summary        = 'Puente de los widgets de Vennett'
  s.description    = 'Guarda la instantánea que leen los widgets de iPhone y repinta.'
  s.author         = ''
  s.homepage       = 'https://vennett.app'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
end
