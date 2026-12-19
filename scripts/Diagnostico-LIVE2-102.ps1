# HMD 1.0.102 - read-only verification. No credentials are opened.
param(
 [string]$Runtime = (Join-Path $env:ProgramFiles 'House Mix Desktop\resources\runtime'),
 [string]$Perfil = (Join-Path $env:LOCALAPPDATA 'HouseMix\OfflineFirst')
)
$ErrorActionPreference='Stop'
$expected=@{
  'api\server.mjs' = '6EC719843A0159C63CFC65DC82F46AAB78471CC3455646B1DEEF8975A6D4CF6E'
  'local-api-host\HouseMix.OfflineFirst.Host.exe' = '7EB419AEF3855F0CAA2D63FFDEFCE1623B9E761B22C8BDC43AF12599B17CC3DC'
  'node\node.exe' = 'D702DAA815EABBFF763C7D3808E235CF031CF2CA70211B56847BC72F51E240E5'
  'postgres\bin\postgres.exe' = 'B928174C4DBF3BD476CDD944D6C6964CC3F8D5315B2B70A452449824CE8CF5C5'
  'postgres\bin\pg_ctl.exe' = '68CA5BCC5BCD643C4A509E495511437F34C70E9315C3BD6D2C3A934CDCF2CE60'
  'postgres\bin\initdb.exe' = '7A089FE412426A5B0FF8E289E5E996AE57E6D6CE90877B16C89F4F0EBEEA0BFD'
  'postgres\bin\pg_dump.exe' = '54760DFD4B3CDFCE92A1F3DCFD8AC01FE9D1AEE8F1480A76684AD1297ECF3AED'
  'postgres\bin\psql.exe' = '596EA73AABF50DAC193C7ABA92D115B4039728B9B41EA27764ECD7ABE0DEAE08'
  'provisioner\HouseMix.OfflineFirst.Provisioner.exe' = '9A938006AA757F2104C95512D57F47E13318DE922919B8D26399827F1739D708'
  'provisioner\schema\001_local_control_plane.sql' = 'D3C874B2E2F2211E2E918EBA3643715BDF40EFEAE35D852091C62EA6ECF3BC12'
  'provisioner\schema\002_one_time_device_enrollment.sql' = '7A0C345B1E97DCC2BA5388AE2BA52CA03D516874F6E73429B039E828247BBEBD'
  'provisioner\schema\003_local_operator_auth.sql' = '531D69FBA703EF2F58A0B420016A4E4F6F2735F7C74A3742E825D78BE7069901'
  'provisioner\schema\004_local_programs.sql' = 'DA3F9F74CAEB9489FFFFF37B3FB223EDDDCDE76FF4E43BEF31A0864D52FC4420'
  'provisioner\schema\005_local_station_import.sql' = 'DE9219072DDB2B3801B4680CDF5ECB5A5AFC00B3861EF62AAC1414EF9DD2CEBD'
  'provisioner\schema\006_local_station_media.sql' = '4D2FDC418FFF8FE147BBCD706CFA0D464E26936CB4B0D3EB2CC4D0D897F8AB87'
  'provisioner\schema\007_local_music.sql' = 'DB22FE8665F4B829E077445C9F85B3E3C2DE37D449F1147CD1422BAF348AA2EB'
  'provisioner\schema\008_local_music_import.sql' = '876336771C2353668500E08E33BBDED3337A101009A67609783021477FF80A49'
  'provisioner\schema\009_local_music_catalog.sql' = '44A3D658AA7EE3EE6004A0205F852BB1742955C6B829F38BA41C8BE2CF42E42E'
  'provisioner\schema\010_local_music_blocked.sql' = '158D0AC37D992B2A127D27C0BC6242545195597D01B69EE5AD709BA48F744D12'
  'provisioner\schema\011_local_authority_fence.sql' = '6426B1C40C7FA697C3696FD6DB6FA18FA416B918513E9B7D3840D0FE0FCE8B90'
  'provisioner\schema\012_local_scripts.sql' = '268B667969084C93CF7E8D5766FED50FBA9847F05F6C14D974C23609845DC7E9'
  'provisioner\schema\013_local_commercial.sql' = 'AC5AD1D3BAFC7D4113D509B441FE70C75DFB745320BD2E1C58C2A7FC1201C528'
  'provisioner\schema\014_local_interactivity.sql' = '9A27B991C5B0573B2E655DFF26C84703EDC98068439D033129D0079018C0E792'
  'provisioner\schema\015_program_reserve_replica.sql' = 'E1F05ABD91F72437C382B46207EEA77888E61F00D7C8DAC67567CB8FC7791441'
  'provisioner\schema\016_program_reserve_provenance.sql' = '9963813E19D7B5EBFB810704BE43F0AB8B499F9EC92F1A95BA44453473018AC8'
  'provisioner\schema\017_local_listener_votes.sql' = '03D1A3B6C42250B1BF8648EB586F9633A3A7CAD76B86C48C4AA8AFEF7FC8B08E'
  'provisioner\schema\018_local_ad_campaigns.sql' = '63A70C81EC945D643532B35ED5C811E458C3D6CF3DECE2A353FD18D37F4E19D2'
  'provisioner\schema\019_local_ads_reporting.sql' = '2F1B73C04F59CB0B448B42BADFFDE5AC0DAB210ADFE361954C3D3C2CD92D36BC'
  'provisioner\schema\020_local_presenter_catalog.sql' = '8AF88C44ED326CA0075DB9D19A59EDFAE597717357E2227210199E19F72D8805'
  'provisioner\schema\021_local_operations_catalog.sql' = 'CDE902825BE9A7892C981D1F18793D2690F69684D0C1E5BD115514190062C85B'
  'provisioner\schema\022_local_blitz_history.sql' = 'ECFA4E95643CD5556EDBEF3C1927E75DD513F433962595C47057D5B6A9AC0870'
  'provisioner\schema\023_local_google_calendar.sql' = '7798749ADBE18FE44D63D8F87CFD8E7B8D7291052E58AAF2B5D1A394BC08DC48'
  'provisioner\schema\024_local_promo_screen.sql' = 'B1907CC6E24CAC5ABAB4AFC427FA1AC9C64A85C5D2462A220AC9D6D9706C999A'
  'provisioner\schema\025_local_studio_catalog.sql' = '45DCE815FF20A3668C0A61DAB939779F1A5DFEE2CBEC29EDC1E210B6E5D8EF39'
  'provisioner\schema\026_local_studio_images.sql' = '922DDECC68D18A895AB082F108225AD4AFAD674B07F449E8048FDE9953345796'
  'provisioner\schema\027_local_teleprompters.sql' = '80E78DBB7860D398FBADCBB3914E8B1816725DBF1B9C42C28A646E44C9A91817'
  'provisioner\schema\028_local_interaction_history.sql' = '242B420E903ADC0D6E0BB618B640F49F55E2C230751D35946806046A05A3D8AC'
  'provisioner\schema\029_local_interaction_schedule.sql' = 'DC531D34A7C745D8DED9209B02923FD14AA946D047819FB6E2A6F96BF89FDD31'
  'provisioner\schema\030_local_interaction_media.sql' = '207163F3FC752F5F1C340CE605D0D7E36DD507457C6D6DAB1E869D89A36C857B'
  'provisioner\schema\031_listener_vote_changes.sql' = 'FBF07B0100C99FF256093FA2FA726E98224A19A8D9EA397076C50229E399937E'
}
$bad=@(foreach($file in $expected.Keys){
  $p=Join-Path $Runtime $file
  if(!(Test-Path -LiteralPath $p -PathType Leaf) -or (Get-FileHash -LiteralPath $p).Hash -ne $expected[$file]){ $file }
})
"Componentes com hash correto: $($expected.Count-$bad.Count)/$($expected.Count)"
$bad | ForEach-Object {"Ausente ou divergente: $_"}
$cred=Join-Path $Perfil 'database-credential.bin'
$data=Join-Path $Perfil 'managed-postgres\data'
$managed=Join-Path $Perfil 'managed-postgres'
$credential=Test-Path -LiteralPath $cred
$cluster=Test-Path -LiteralPath (Join-Path $data 'PG_VERSION')
$tls=Test-Path -LiteralPath (Join-Path $Perfil 'station-lan-certificate.pem')
$port=([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 55433)
"Credencial presente: $credential"
"PG_VERSION presente: $cluster"
"Porta TCP 55433 em escuta: $port"
"Certificado LAN presente: $tls"
if($bad.Count){'PARE. Confira a versao instalada e o caminho do HMD.'}
elseif($credential -and $cluster){'Instancia ja preparada. Nao reprovisione. Verifique o servidor e a importacao.'}
elseif($credential -or (Test-Path -LiteralPath $managed) -or $port -or $tls){'PARE. Ha configuracao anterior ou porta ocupada. Nao crie outra instancia.'}
else{'Sem sinais de instancia gerenciada nesta conta. Confirme o usuario Windows e o backup antes de preparar.'}
'A escuta de porta nao comprova o banco, a identidade, a LAN ou o Plano A.'

